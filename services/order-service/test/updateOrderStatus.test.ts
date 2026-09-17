import { describe, it, expect, vi, beforeEach } from 'vitest';
import { OrderStatus, UserRole, KAFKA_TOPICS, PaymentMethod, PaymentStatus } from '@quickbite/shared';
import { mockResponse, mockRequest, CUSTOMER, OTHER_CUSTOMER, OWNER, DRIVER } from './helpers';

vi.mock('../src/config/db', () => ({ query: vi.fn(), getClient: vi.fn(), default: {} }));
vi.mock('../src/config/kafka', () => ({ publishEvent: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../src/utils/restaurantClient', () => ({
  getRestaurant: vi.fn(),
  getMenuItems: vi.fn(),
}));

const { query } = await import('../src/config/db');
const { publishEvent } = await import('../src/config/kafka');
const { getRestaurant } = await import('../src/utils/restaurantClient');
const { updateOrderStatus, getRestaurantOrders } = await import('../src/controllers/order.controller');

const ORDER_ID = 'order-1';

function order(overrides: Record<string, unknown> = {}) {
  return {
    id: ORDER_ID,
    user_id: CUSTOMER.userId,
    restaurant_id: 'rest-1',
    status: OrderStatus.PENDING,
    driver_id: null,
    // The column defaults: an order is cash on delivery unless it says otherwise.
    payment_method: PaymentMethod.COD,
    payment_status: PaymentStatus.PENDING,
    ...overrides,
  };
}

/**
 * Stubs the SELECT that loads the order, and lets a test control what the
 * subsequent UPDATE returns - which is how the atomic driver claim reports
 * whether it won the race.
 */
function arrange(orderRow: unknown, updateReturns: unknown[] = [{ id: ORDER_ID }]) {
  vi.mocked(query).mockImplementation(async (text: string) => {
    if (text.startsWith('SELECT * FROM orders')) return (orderRow ? [orderRow] : []) as never;
    if (text.trim().startsWith('UPDATE orders')) return updateReturns as never;
    return [] as never;
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getRestaurant).mockResolvedValue({ _id: 'rest-1', ownerId: OWNER.userId } as never);
});

describe('updateOrderStatus - transition legality', () => {
  it('lets the owner confirm a pending order', async () => {
    arrange(order());
    const req = mockRequest({ user: OWNER, params: { id: ORDER_ID }, body: { status: OrderStatus.CONFIRMED } });
    const { res, status } = mockResponse();

    await updateOrderStatus(req, res);

    expect(status()).toBe(200);
  });

  it('404s for an unknown order', async () => {
    arrange(null);
    const req = mockRequest({ user: OWNER, params: { id: ORDER_ID }, body: { status: OrderStatus.CONFIRMED } });
    const { res, status } = mockResponse();

    await updateOrderStatus(req, res);

    expect(status()).toBe(404);
  });

  // Skipping stages would let an order be marked delivered before it was cooked.
  it('409s on a transition that skips a stage', async () => {
    arrange(order({ status: OrderStatus.PENDING }));
    const req = mockRequest({ user: DRIVER, params: { id: ORDER_ID }, body: { status: OrderStatus.DELIVERED } });
    const { res, status, body } = mockResponse();

    await updateOrderStatus(req, res);

    expect(status()).toBe(409);
    expect(body().error).toMatch(/Cannot transition/);
  });

  it('409s on a transition out of a terminal status', async () => {
    arrange(order({ status: OrderStatus.DELIVERED }));
    const req = mockRequest({ user: OWNER, params: { id: ORDER_ID }, body: { status: OrderStatus.PREPARING } });
    const { res, status } = mockResponse();

    await updateOrderStatus(req, res);

    expect(status()).toBe(409);
  });

  it('400s on a status outside the enum', async () => {
    const req = mockRequest({ user: OWNER, params: { id: ORDER_ID }, body: { status: 'teleported' } });
    const { res, status } = mockResponse();

    await updateOrderStatus(req, res);

    expect(status()).toBe(400);
  });

  // The role check and the transition check are one gate: a driver holding a
  // valid transition for a different role must still be refused.
  it('409s when the transition exists but not for this role', async () => {
    arrange(order({ status: OrderStatus.PENDING }));
    const req = mockRequest({ user: DRIVER, params: { id: ORDER_ID }, body: { status: OrderStatus.CONFIRMED } });
    const { res, status } = mockResponse();

    await updateOrderStatus(req, res);

    expect(status()).toBe(409);
  });
});

describe('updateOrderStatus - payment gate', () => {
  // The kitchen must not start cooking an online order nobody has paid for -
  // the customer can abandon payment, and the food would be wasted.
  it.each([PaymentMethod.CARD, PaymentMethod.UPI])('409s confirming an unpaid %s order', async (method) => {
    arrange(order({ payment_method: method, payment_status: PaymentStatus.PENDING }));
    const req = mockRequest({ user: OWNER, params: { id: ORDER_ID }, body: { status: OrderStatus.CONFIRMED } });
    const { res, status, body } = mockResponse();

    await updateOrderStatus(req, res);

    expect(status()).toBe(409);
    expect(body().error).toMatch(/complete payment/i);
    expect(publishEvent).not.toHaveBeenCalled();
  });

  it('409s confirming an online order whose payment failed', async () => {
    arrange(order({ payment_method: PaymentMethod.CARD, payment_status: PaymentStatus.FAILED }));
    const req = mockRequest({ user: OWNER, params: { id: ORDER_ID }, body: { status: OrderStatus.CONFIRMED } });
    const { res, status } = mockResponse();

    await updateOrderStatus(req, res);

    expect(status()).toBe(409);
  });

  it('confirms an online order once it is paid', async () => {
    arrange(order({ payment_method: PaymentMethod.CARD, payment_status: PaymentStatus.PAID }));
    const req = mockRequest({ user: OWNER, params: { id: ORDER_ID }, body: { status: OrderStatus.CONFIRMED } });
    const { res, status } = mockResponse();

    await updateOrderStatus(req, res);

    expect(status()).toBe(200);
  });

  // Cash is collected at the door, so there is nothing to wait for.
  it('confirms a cash order straight away', async () => {
    arrange(order({ payment_method: PaymentMethod.COD, payment_status: PaymentStatus.PENDING }));
    const req = mockRequest({ user: OWNER, params: { id: ORDER_ID }, body: { status: OrderStatus.CONFIRMED } });
    const { res, status } = mockResponse();

    await updateOrderStatus(req, res);

    expect(status()).toBe(200);
  });

  // An unpaid order must still be cancellable - by the customer walking away,
  // or by a restaurant that cannot fulfil it.
  it.each([
    ['the customer', CUSTOMER],
    ['the owner', OWNER],
  ])('lets %s cancel an unpaid online order', async (_label, user) => {
    arrange(order({ payment_method: PaymentMethod.CARD, payment_status: PaymentStatus.PENDING }));
    const req = mockRequest({ user, params: { id: ORDER_ID }, body: { status: OrderStatus.CANCELLED } });
    const { res, status } = mockResponse();

    await updateOrderStatus(req, res);

    expect(status()).toBe(200);
  });

  // Ownership is checked first, so a stranger learns nothing about payment state.
  it('still 403s a non-owner before revealing the payment state', async () => {
    arrange(order({ payment_method: PaymentMethod.CARD, payment_status: PaymentStatus.PENDING }));
    vi.mocked(getRestaurant).mockResolvedValue({ _id: 'rest-1', ownerId: 'someone-else' } as never);
    const req = mockRequest({ user: OWNER, params: { id: ORDER_ID }, body: { status: OrderStatus.CONFIRMED } });
    const { res, status } = mockResponse();

    await updateOrderStatus(req, res);

    expect(status()).toBe(403);
  });
});

describe('updateOrderStatus - ownership', () => {
  it('lets a customer cancel their own pending order', async () => {
    arrange(order());
    const req = mockRequest({ user: CUSTOMER, params: { id: ORDER_ID }, body: { status: OrderStatus.CANCELLED } });
    const { res, status } = mockResponse();

    await updateOrderStatus(req, res);

    expect(status()).toBe(200);
  });

  it('403s when a customer tries to cancel someone else’s order', async () => {
    arrange(order());
    const req = mockRequest({
      user: OTHER_CUSTOMER,
      params: { id: ORDER_ID },
      body: { status: OrderStatus.CANCELLED },
    });
    const { res, status } = mockResponse();

    await updateOrderStatus(req, res);

    expect(status()).toBe(403);
  });

  it('403s when an owner acts on an order from a restaurant they do not own', async () => {
    arrange(order());
    vi.mocked(getRestaurant).mockResolvedValue({ _id: 'rest-1', ownerId: 'someone-else' } as never);
    const req = mockRequest({ user: OWNER, params: { id: ORDER_ID }, body: { status: OrderStatus.CONFIRMED } });
    const { res, status, body } = mockResponse();

    await updateOrderStatus(req, res);

    expect(status()).toBe(403);
    expect(body().error).toMatch(/do not own/i);
  });

  it('403s when the restaurant cannot be resolved at all', async () => {
    arrange(order());
    vi.mocked(getRestaurant).mockResolvedValue(null);
    const req = mockRequest({ user: OWNER, params: { id: ORDER_ID }, body: { status: OrderStatus.CONFIRMED } });
    const { res, status } = mockResponse();

    await updateOrderStatus(req, res);

    expect(status()).toBe(403);
  });
});

describe('updateOrderStatus - driver claiming', () => {
  it('claims a ready order and records the driver', async () => {
    arrange(order({ status: OrderStatus.READY }));
    const req = mockRequest({ user: DRIVER, params: { id: ORDER_ID }, body: { status: OrderStatus.PICKED_UP } });
    const { res, status } = mockResponse();

    await updateOrderStatus(req, res);

    expect(status()).toBe(200);
    const update = vi.mocked(query).mock.calls.find(([text]) =>
      String(text).includes('driver_id = $2')
    );
    expect(update?.[1]).toContain(DRIVER.userId);
  });

  // The claim is a conditional UPDATE re-checking status='ready'. When a second
  // driver loses the race the UPDATE matches nothing and returns no rows.
  it('409s when another driver won the race', async () => {
    arrange(order({ status: OrderStatus.READY }), []);
    const req = mockRequest({ user: DRIVER, params: { id: ORDER_ID }, body: { status: OrderStatus.PICKED_UP } });
    const { res, status, body } = mockResponse();

    await updateOrderStatus(req, res);

    expect(status()).toBe(409);
    expect(body().error).toMatch(/already picked up/i);
  });

  it('claims with a WHERE clause that re-checks the status', async () => {
    arrange(order({ status: OrderStatus.READY }));
    const req = mockRequest({ user: DRIVER, params: { id: ORDER_ID }, body: { status: OrderStatus.PICKED_UP } });
    const { res } = mockResponse();

    await updateOrderStatus(req, res);

    const update = vi.mocked(query).mock.calls.find(([text]) =>
      String(text).includes('UPDATE orders SET status = $1, driver_id')
    );
    // Without `AND status = $4` two concurrent claims could both succeed.
    expect(String(update?.[0])).toContain('AND status = $4');
    expect(update?.[1]).toContain(OrderStatus.READY);
  });

  // A driver must not be able to close out a delivery they never picked up.
  it('403s when a different driver tries to mark it delivered', async () => {
    arrange(order({ status: OrderStatus.PICKED_UP, driver_id: 'driver-other' }));
    const req = mockRequest({ user: DRIVER, params: { id: ORDER_ID }, body: { status: OrderStatus.DELIVERED } });
    const { res, status, body } = mockResponse();

    await updateOrderStatus(req, res);

    expect(status()).toBe(403);
    expect(body().error).toMatch(/who picked up/i);
  });

  it('lets the assigned driver mark it delivered', async () => {
    arrange(order({ status: OrderStatus.PICKED_UP, driver_id: DRIVER.userId }));
    const req = mockRequest({ user: DRIVER, params: { id: ORDER_ID }, body: { status: OrderStatus.DELIVERED } });
    const { res, status } = mockResponse();

    await updateOrderStatus(req, res);

    expect(status()).toBe(200);
  });

  // A driver carrying several deliveries at once is supported, so claiming must
  // not depend on the driver having no other active order.
  it('lets one driver claim a second order while still holding another', async () => {
    arrange(order({ id: 'order-2', status: OrderStatus.READY }));
    const req = mockRequest({ user: DRIVER, params: { id: 'order-2' }, body: { status: OrderStatus.PICKED_UP } });
    const { res, status } = mockResponse();

    await updateOrderStatus(req, res);

    expect(status()).toBe(200);
  });
});

describe('updateOrderStatus - notifications', () => {
  it('publishes both a status event and a customer notification', async () => {
    arrange(order());
    const req = mockRequest({ user: OWNER, params: { id: ORDER_ID }, body: { status: OrderStatus.CONFIRMED } });
    const { res } = mockResponse();

    await updateOrderStatus(req, res);

    expect(publishEvent).toHaveBeenCalledWith(
      KAFKA_TOPICS.ORDER_CONFIRMED,
      expect.objectContaining({ orderId: ORDER_ID, status: OrderStatus.CONFIRMED })
    );
    expect(publishEvent).toHaveBeenCalledWith(
      KAFKA_TOPICS.NOTIFICATION_SEND,
      // Addressed to the customer who placed it, not whoever changed the status.
      expect.objectContaining({ userId: CUSTOMER.userId, type: 'order_update' })
    );
  });

  it('still succeeds when publishing fails', async () => {
    arrange(order());
    vi.mocked(publishEvent).mockRejectedValue(new Error('broker down'));
    const req = mockRequest({ user: OWNER, params: { id: ORDER_ID }, body: { status: OrderStatus.CONFIRMED } });
    const { res, status } = mockResponse();

    await updateOrderStatus(req, res);

    expect(status()).toBe(200);
  });
});

describe('getRestaurantOrders - status filter', () => {
  beforeEach(() => {
    vi.mocked(query).mockImplementation(async (text: string) => {
      if (text.includes('COUNT(*)')) return [{ count: '3' }] as never;
      return [] as never;
    });
  });

  it('403s for someone who does not own the restaurant', async () => {
    vi.mocked(getRestaurant).mockResolvedValue({ _id: 'rest-1', ownerId: 'other' } as never);
    const req = mockRequest({ user: OWNER, params: { restaurantId: 'rest-1' } });
    const { res, status } = mockResponse();

    await getRestaurantOrders(req, res);

    expect(status()).toBe(403);
  });

  it('404s when the restaurant does not exist', async () => {
    vi.mocked(getRestaurant).mockResolvedValue(null);
    const req = mockRequest({ user: OWNER, params: { restaurantId: 'rest-1' } });
    const { res, status } = mockResponse();

    await getRestaurantOrders(req, res);

    expect(status()).toBe(404);
  });

  it('passes the parsed statuses to SQL as an array parameter', async () => {
    const req = mockRequest({
      user: OWNER,
      params: { restaurantId: 'rest-1' },
      query: { status: 'pending,confirmed' },
    });
    const { res, status } = mockResponse();

    await getRestaurantOrders(req, res);

    expect(status()).toBe(200);
    const select = vi.mocked(query).mock.calls.find(([text]) =>
      String(text).includes('status = ANY($2)')
    );
    expect(select?.[1]?.[1]).toEqual(['pending', 'confirmed']);
  });

  it('tolerates spaces around the commas', async () => {
    const req = mockRequest({
      user: OWNER,
      params: { restaurantId: 'rest-1' },
      query: { status: 'pending , confirmed' },
    });
    const { res, status } = mockResponse();

    await getRestaurantOrders(req, res);

    expect(status()).toBe(200);
    const select = vi.mocked(query).mock.calls.find(([text]) =>
      String(text).includes('status = ANY($2)')
    );
    expect(select?.[1]?.[1]).toEqual(['pending', 'confirmed']);
  });

  it('runs the unfiltered query when no status is given', async () => {
    const req = mockRequest({ user: OWNER, params: { restaurantId: 'rest-1' } });
    const { res, status } = mockResponse();

    await getRestaurantOrders(req, res);

    expect(status()).toBe(200);
    const anyCall = vi.mocked(query).mock.calls.some(([text]) =>
      String(text).includes('status = ANY')
    );
    expect(anyCall).toBe(false);
  });

  // The status list is interpolated nowhere near the SQL string, but it is
  // validated against the enum first so a bad value never reaches the database.
  it.each([
    'not_a_status',
    "pending') OR 1=1--",
    'pending;DROP TABLE orders',
    'PENDING',
    'pending,bogus',
    '',
  ])('400s on the status value %j', async (status) => {
    const req = mockRequest({ user: OWNER, params: { restaurantId: 'rest-1' }, query: { status } });
    const { res, status: got } = mockResponse();

    await getRestaurantOrders(req, res);

    if (status === '') {
      // An empty string means "no filter", not an invalid one.
      expect(got()).toBe(200);
    } else {
      expect(got()).toBe(400);
      expect(vi.mocked(query).mock.calls.every(([t]) => !String(t).includes('DROP'))).toBe(true);
    }
  });

  it.each(Object.values(OrderStatus))('accepts the real status %s', async (status) => {
    const req = mockRequest({ user: OWNER, params: { restaurantId: 'rest-1' }, query: { status } });
    const { res, status: got } = mockResponse();

    await getRestaurantOrders(req, res);

    expect(got()).toBe(200);
  });
});
