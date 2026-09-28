import { Response } from 'express';
import { z } from 'zod';
import { query, getClient } from '../config/db';
import { publishEvent } from '../config/kafka';
import { getRestaurant, getMenuItems } from '../utils/restaurantClient';
import { getUserContact } from '../utils/userClient';
import { getAllowedRoles } from '../utils/stateMachine';
import {
  successResponse,
  errorResponse,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  UserRole,
  KAFKA_TOPICS,
  JwtPayload,
} from '@quickbite/shared';
import { AuthRequest } from '../middleware/auth.middleware';

interface OrderRow {
  id: string;
  user_id: string;
  restaurant_id: string;
  status: string;
  driver_id: string | null;
  total_amount: number;
  delivery_fee: number;
  delivery_address: unknown;
  payment_status: string;
  payment_method: string;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

// ─── Validation Schemas ───────────────────────────────────────────

const AddressSchema = z.object({
  street: z.string().min(1),
  city: z.string().min(1),
  state: z.string().optional(),
  pincode: z.string().min(1),
  lat: z.number().optional(),
  lng: z.number().optional(),
});

const PlaceOrderSchema = z.object({
  restaurantId: z.string().min(1),
  items: z
    .array(
      z.object({
        menuItemId: z.string().min(1),
        quantity: z.number().int().positive(),
        customizations: z.record(z.unknown()).optional(),
      })
    )
    .min(1),
  deliveryAddress: AddressSchema,
  paymentMethod: z.nativeEnum(PaymentMethod).optional().default(PaymentMethod.COD),
  notes: z.string().max(500).optional(),
});

const ListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(50).optional().default(20),
});

/**
 * A restaurant's order list is split into a live kitchen queue and history.
 * Filtering server-side keeps the queue complete - filtering a single page
 * client-side would hide pending orders once history outgrows one page.
 */
const RestaurantOrdersQuerySchema = ListQuerySchema.extend({
  status: z
    .string()
    .optional()
    .transform((value, ctx) => {
      if (!value) return undefined;
      const statuses = value.split(',').map((s) => s.trim());
      const allowed = Object.values(OrderStatus) as string[];
      const invalid = statuses.find((s) => !allowed.includes(s));
      if (invalid) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Unknown status: ${invalid}` });
        return z.NEVER;
      }
      return statuses;
    }),
});

const UpdateStatusSchema = z.object({
  status: z.nativeEnum(OrderStatus),
});

const STATUS_TOPIC: Partial<Record<OrderStatus, string>> = {
  [OrderStatus.CONFIRMED]: KAFKA_TOPICS.ORDER_CONFIRMED,
  [OrderStatus.PREPARING]: KAFKA_TOPICS.ORDER_PREPARING,
  [OrderStatus.READY]: KAFKA_TOPICS.ORDER_READY,
  [OrderStatus.PICKED_UP]: KAFKA_TOPICS.ORDER_PICKED_UP,
  [OrderStatus.DELIVERED]: KAFKA_TOPICS.ORDER_DELIVERED,
  [OrderStatus.CANCELLED]: KAFKA_TOPICS.ORDER_CANCELLED,
};

async function authorizeOrderAccess(
  order: OrderRow,
  user: JwtPayload
): Promise<{ status: number; message: string } | null> {
  if (user.role === UserRole.CUSTOMER) {
    if (order.user_id !== user.userId) {
      return { status: 403, message: 'You do not have access to this order' };
    }
    return null;
  }
  if (user.role === UserRole.RESTAURANT_OWNER) {
    const restaurant = await getRestaurant(order.restaurant_id);
    if (!restaurant || restaurant.ownerId !== user.userId) {
      return { status: 403, message: 'You do not have access to this order' };
    }
    return null;
  }
  if (user.role === UserRole.DRIVER) {
    // Unclaimed orders are visible to any driver deciding whether to pick them
    // up; once claimed, only the assigned driver can see/act on it further.
    if (order.status === OrderStatus.READY) return null;
    if (
      (order.status === OrderStatus.PICKED_UP || order.status === OrderStatus.DELIVERED) &&
      order.driver_id === user.userId
    ) {
      return null;
    }
    return { status: 403, message: 'This order is not available to you' };
  }
  return { status: 403, message: 'Forbidden' };
}

function withItemsQuery(whereClause: string): string {
  return `SELECT o.*, COALESCE(json_agg(oi.*) FILTER (WHERE oi.id IS NOT NULL), '[]') AS items
          FROM orders o LEFT JOIN order_items oi ON oi.order_id = o.id
          WHERE ${whereClause}
          GROUP BY o.id
          ORDER BY o.created_at DESC
          LIMIT $2 OFFSET $3`;
}

// ─── Controllers ──────────────────────────────────────────────────

export async function placeOrder(req: AuthRequest, res: Response) {
  try {
    const parsed = PlaceOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json(errorResponse(parsed.error.errors[0].message));
    }
    const { restaurantId, items, deliveryAddress, paymentMethod, notes } = parsed.data;

    const restaurant = await getRestaurant(restaurantId);
    if (!restaurant) return res.status(404).json(errorResponse('Restaurant not found'));
    if (!restaurant.isOpen) return res.status(409).json(errorResponse('Restaurant is currently closed'));
    if (restaurant.address.city.trim().toLowerCase() !== deliveryAddress.city.trim().toLowerCase()) {
      return res
        .status(409)
        .json(errorResponse(`This restaurant only delivers within ${restaurant.address.city}`));
    }

    const menuItems = await getMenuItems(restaurantId);
    const menuById = new Map(menuItems.map((m) => [m._id, m]));

    const orderItems: {
      menuItemId: string;
      name: string;
      price: number;
      quantity: number;
      customizations?: unknown;
    }[] = [];
    let subtotal = 0;

    for (const item of items) {
      const menuItem = menuById.get(item.menuItemId);
      if (!menuItem) {
        return res.status(400).json(errorResponse(`Menu item ${item.menuItemId} not found on this restaurant`));
      }
      if (!menuItem.isAvailable) {
        return res.status(409).json(errorResponse(`${menuItem.name} is currently unavailable`));
      }
      subtotal += menuItem.price * item.quantity;
      orderItems.push({
        menuItemId: item.menuItemId,
        name: menuItem.name,
        price: menuItem.price,
        quantity: item.quantity,
        customizations: item.customizations,
      });
    }

    if (subtotal < restaurant.minOrderAmount) {
      return res.status(409).json(errorResponse(`Minimum order amount is ${restaurant.minOrderAmount}`));
    }

    const totalAmount = subtotal + restaurant.deliveryFee;
    const client = await getClient();
    try {
      await client.query('BEGIN');
      const orderResult = await client.query<{ id: string }>(
        `INSERT INTO orders (user_id, restaurant_id, status, total_amount, delivery_fee, delivery_address, payment_method, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [
          req.user!.userId,
          restaurantId,
          OrderStatus.PENDING,
          totalAmount,
          restaurant.deliveryFee,
          JSON.stringify(deliveryAddress),
          paymentMethod,
          notes ?? null,
        ]
      );
      const orderId = orderResult.rows[0].id;

      for (const item of orderItems) {
        await client.query(
          `INSERT INTO order_items (order_id, menu_item_id, name, price, quantity, customizations)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [
            orderId,
            item.menuItemId,
            item.name,
            item.price,
            item.quantity,
            item.customizations ? JSON.stringify(item.customizations) : null,
          ]
        );
      }

      await client.query('COMMIT');

      const event = {
        orderId,
        userId: req.user!.userId,
        restaurantId,
        items: orderItems.map(({ menuItemId, name, quantity, price }) => ({ menuItemId, name, quantity, price })),
        totalAmount,
        deliveryAddress,
        paymentMethod,
        timestamp: new Date().toISOString(),
      };
      publishEvent(KAFKA_TOPICS.ORDER_PLACED, event).catch((err) => console.error('Kafka publish error:', err));

      return res
        .status(201)
        .json(
          successResponse(
            { id: orderId, status: OrderStatus.PENDING, totalAmount, paymentMethod, items: orderItems },
            'Order placed successfully'
          )
        );
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('placeOrder error:', err);
    return res.status(500).json(errorResponse('Internal server error'));
  }
}

export async function getMyOrders(req: AuthRequest, res: Response) {
  try {
    const parsed = ListQuerySchema.safeParse(req.query);
    if (!parsed.success) return res.status(400).json(errorResponse(parsed.error.errors[0].message));
    const { page, limit } = parsed.data;
    const offset = (page - 1) * limit;

    const [orders, countRows] = await Promise.all([
      query(withItemsQuery('o.user_id = $1'), [req.user!.userId, limit, offset]),
      query<{ count: string }>('SELECT COUNT(*) FROM orders WHERE user_id = $1', [req.user!.userId]),
    ]);
    const total = Number(countRows[0].count);

    return res.json(successResponse({ data: orders, total, page, limit, totalPages: Math.ceil(total / limit) }));
  } catch (err) {
    console.error('getMyOrders error:', err);
    return res.status(500).json(errorResponse('Internal server error'));
  }
}

export async function getRestaurantOrders(req: AuthRequest, res: Response) {
  try {
    const { restaurantId } = req.params;
    const restaurant = await getRestaurant(restaurantId);
    if (!restaurant) return res.status(404).json(errorResponse('Restaurant not found'));
    if (restaurant.ownerId !== req.user!.userId) {
      return res.status(403).json(errorResponse('You do not own this restaurant'));
    }

    const parsed = RestaurantOrdersQuerySchema.safeParse(req.query);
    if (!parsed.success) return res.status(400).json(errorResponse(parsed.error.errors[0].message));
    const { page, limit, status } = parsed.data;
    const offset = (page - 1) * limit;

    // Two shapes of query, so the status filter stays a real WHERE clause
    // rather than a string concatenation.
    const [orders, countRows] = status
      ? await Promise.all([
          query(
            `SELECT o.*, COALESCE(json_agg(oi.*) FILTER (WHERE oi.id IS NOT NULL), '[]') AS items
             FROM orders o LEFT JOIN order_items oi ON oi.order_id = o.id
             WHERE o.restaurant_id = $1 AND o.status = ANY($2)
             GROUP BY o.id
             ORDER BY o.created_at DESC
             LIMIT $3 OFFSET $4`,
            [restaurantId, status, limit, offset]
          ),
          query<{ count: string }>(
            'SELECT COUNT(*) FROM orders WHERE restaurant_id = $1 AND status = ANY($2)',
            [restaurantId, status]
          ),
        ])
      : await Promise.all([
          query(withItemsQuery('o.restaurant_id = $1'), [restaurantId, limit, offset]),
          query<{ count: string }>('SELECT COUNT(*) FROM orders WHERE restaurant_id = $1', [restaurantId]),
        ]);
    const total = Number(countRows[0].count);

    return res.json(successResponse({ data: orders, total, page, limit, totalPages: Math.ceil(total / limit) }));
  } catch (err) {
    console.error('getRestaurantOrders error:', err);
    return res.status(500).json(errorResponse('Internal server error'));
  }
}

export async function getAvailableOrders(req: AuthRequest, res: Response) {
  try {
    const parsed = ListQuerySchema.safeParse(req.query);
    if (!parsed.success) return res.status(400).json(errorResponse(parsed.error.errors[0].message));
    const { page, limit } = parsed.data;
    const offset = (page - 1) * limit;

    // Unclaimed orders ready for pickup (visible to every driver) plus this
    // driver's own already-claimed deliveries still in progress.
    const [orders, countRows] = await Promise.all([
      query(
        `SELECT o.*, COALESCE(json_agg(oi.*) FILTER (WHERE oi.id IS NOT NULL), '[]') AS items
         FROM orders o LEFT JOIN order_items oi ON oi.order_id = o.id
         WHERE o.status = $1 OR (o.status = $2 AND o.driver_id = $3)
         GROUP BY o.id
         ORDER BY o.created_at ASC
         LIMIT $4 OFFSET $5`,
        [OrderStatus.READY, OrderStatus.PICKED_UP, req.user!.userId, limit, offset]
      ),
      query<{ count: string }>(
        'SELECT COUNT(*) FROM orders WHERE status = $1 OR (status = $2 AND driver_id = $3)',
        [OrderStatus.READY, OrderStatus.PICKED_UP, req.user!.userId]
      ),
    ]);
    const total = Number(countRows[0].count);

    return res.json(successResponse({ data: orders, total, page, limit, totalPages: Math.ceil(total / limit) }));
  } catch (err) {
    console.error('getAvailableOrders error:', err);
    return res.status(500).json(errorResponse('Internal server error'));
  }
}

export async function getOrder(req: AuthRequest, res: Response) {
  try {
    const { id } = req.params;
    const orders = await query<OrderRow>(
      `SELECT o.*, COALESCE(json_agg(oi.*) FILTER (WHERE oi.id IS NOT NULL), '[]') AS items
       FROM orders o LEFT JOIN order_items oi ON oi.order_id = o.id
       WHERE o.id = $1 GROUP BY o.id`,
      [id]
    );
    if (orders.length === 0) return res.status(404).json(errorResponse('Order not found'));
    const order = orders[0];

    const authError = await authorizeOrderAccess(order, req.user!);
    if (authError) return res.status(authError.status).json(errorResponse(authError.message));

    return res.json(successResponse(order));
  } catch (err) {
    console.error('getOrder error:', err);
    return res.status(500).json(errorResponse('Internal server error'));
  }
}

/**
 * The name and phone of the driver carrying an order, for the customer who
 * placed it.
 *
 * Narrower than who may read the order: the restaurant and the driver can see
 * the order, but only the customer is waiting at the door. And only while the
 * food is on its way - once it is delivered or cancelled there is no reason
 * left to call, so a driver's number is not a permanent part of anyone's
 * order history.
 */
export async function getOrderDriver(req: AuthRequest, res: Response) {
  try {
    const orders = await query<Pick<OrderRow, 'user_id' | 'status' | 'driver_id'>>(
      'SELECT user_id, status, driver_id FROM orders WHERE id = $1',
      [req.params.id]
    );
    if (orders.length === 0) return res.status(404).json(errorResponse('Order not found'));
    const order = orders[0];

    if (req.user!.role !== UserRole.CUSTOMER || order.user_id !== req.user!.userId) {
      return res.status(403).json(errorResponse('You do not have access to this order'));
    }
    if (order.status !== OrderStatus.PICKED_UP || !order.driver_id) {
      return res
        .status(409)
        .json(errorResponse('Driver details are shared only while your order is on its way'));
    }

    const contact = await getUserContact(order.driver_id);
    if (!contact) return res.status(502).json(errorResponse('Could not load the driver details'));

    return res.json(successResponse(contact));
  } catch (err) {
    console.error('getOrderDriver error:', err);
    return res.status(500).json(errorResponse('Internal server error'));
  }
}

export async function updateOrderStatus(req: AuthRequest, res: Response) {
  try {
    const { id } = req.params;
    const parsed = UpdateStatusSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json(errorResponse(parsed.error.errors[0].message));
    const { status: nextStatus } = parsed.data;

    const orders = await query<OrderRow>('SELECT * FROM orders WHERE id = $1', [id]);
    if (orders.length === 0) return res.status(404).json(errorResponse('Order not found'));
    const order = orders[0];

    const allowedRoles = getAllowedRoles(order.status as OrderStatus, nextStatus);
    if (!allowedRoles || !allowedRoles.includes(req.user!.role)) {
      return res.status(409).json(errorResponse(`Cannot transition order from ${order.status} to ${nextStatus}`));
    }

    if (req.user!.role === UserRole.CUSTOMER && order.user_id !== req.user!.userId) {
      return res.status(403).json(errorResponse('You do not have access to this order'));
    }
    if (req.user!.role === UserRole.RESTAURANT_OWNER) {
      const restaurant = await getRestaurant(order.restaurant_id);
      if (!restaurant || restaurant.ownerId !== req.user!.userId) {
        return res.status(403).json(errorResponse('You do not own this restaurant'));
      }
    }
    // An online order is only real once it is paid. Cash orders are paid at the
    // door, so they can be accepted straight away. Checked after ownership, so
    // someone who does not own the restaurant still gets a 403, not a hint.
    if (
      nextStatus === OrderStatus.CONFIRMED &&
      order.payment_method !== PaymentMethod.COD &&
      order.payment_status !== PaymentStatus.PAID
    ) {
      return res.status(409).json(errorResponse('Waiting for the customer to complete payment'));
    }
    if (req.user!.role === UserRole.DRIVER && nextStatus === OrderStatus.DELIVERED && order.driver_id !== req.user!.userId) {
      return res.status(403).json(errorResponse('Only the driver who picked up this order can mark it delivered'));
    }

    if (req.user!.role === UserRole.DRIVER && nextStatus === OrderStatus.PICKED_UP) {
      // Atomic claim: the WHERE clause re-checks status='ready' so two drivers
      // racing to pick up the same order can't both succeed.
      const claimed = await query<{ id: string }>(
        `UPDATE orders SET status = $1, driver_id = $2, updated_at = NOW()
         WHERE id = $3 AND status = $4 RETURNING id`,
        [nextStatus, req.user!.userId, id, OrderStatus.READY]
      );
      if (claimed.length === 0) {
        return res.status(409).json(errorResponse('This order was already picked up by another driver'));
      }
    } else {
      await query('UPDATE orders SET status = $1, updated_at = NOW() WHERE id = $2', [nextStatus, id]);
    }

    const topic = STATUS_TOPIC[nextStatus];
    if (topic) {
      // On pickup the driver is whoever just claimed it; on every other
      // transition it is whatever the row already held (null until pickup).
      const driverId =
        nextStatus === OrderStatus.PICKED_UP ? req.user!.userId : order.driver_id ?? undefined;
      const event = {
        orderId: id,
        userId: order.user_id,
        restaurantId: order.restaurant_id,
        status: nextStatus,
        driverId: driverId ?? undefined,
        timestamp: new Date().toISOString(),
      };
      publishEvent(topic, event).catch((err) => console.error('Kafka publish error:', err));
      publishEvent(KAFKA_TOPICS.NOTIFICATION_SEND, {
        userId: order.user_id,
        type: 'order_update',
        title: 'Order update',
        message: `Your order is now ${nextStatus}`,
        metadata: { orderId: id, status: nextStatus },
        timestamp: new Date().toISOString(),
      }).catch((err) => console.error('Kafka publish error:', err));
    }

    return res.json(successResponse(null, `Order status updated to ${nextStatus}`));
  } catch (err) {
    console.error('updateOrderStatus error:', err);
    return res.status(500).json(errorResponse('Internal server error'));
  }
}
