import { Address, OrderStatus } from '@quickbite/shared';

const ORDER_SERVICE_URL = process.env.ORDER_SERVICE_URL || 'http://localhost:3003';

export interface TrackedOrder {
  id: string;
  user_id: string;
  restaurant_id: string;
  status: OrderStatus;
  driver_id: string | null;
  delivery_address: Address;
}

export type OrderLookup =
  | { ok: true; order: TrackedOrder }
  | { ok: false; status: number; message: string };

/**
 * Fetches the order as the caller, by forwarding their own bearer token.
 *
 * This is deliberately not a trusted internal read. order-service already
 * decides who may see an order - the customer who placed it, the owner of the
 * restaurant, the assigned driver, and any driver while it is unclaimed - and
 * that rule is tested there. Re-implementing it here would mean two copies of
 * an authorization rule, and the copy that drifts is the one that leaks. So
 * tracking answers exactly who order-service answers, and a 403 there is a 403
 * here.
 */
export async function getOrderAs(orderId: string, bearerToken: string): Promise<OrderLookup> {
  let res: Response;
  try {
    res = await fetch(`${ORDER_SERVICE_URL}/api/v1/orders/${encodeURIComponent(orderId)}`, {
      headers: { Authorization: `Bearer ${bearerToken}` },
    });
  } catch (err) {
    console.error('order-service unreachable:', err);
    return { ok: false, status: 503, message: 'Order service unavailable' };
  }

  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    return {
      ok: false,
      status: res.status,
      message: body?.error || 'Order not found',
    };
  }

  const body = (await res.json()) as { data: TrackedOrder };
  return { ok: true, order: body.data };
}
