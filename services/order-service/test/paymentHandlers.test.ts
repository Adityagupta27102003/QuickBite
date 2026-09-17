import { describe, it, expect, vi, beforeEach } from 'vitest';
import { KAFKA_TOPICS, OrderStatus, PaymentMethod, PaymentStatus } from '@quickbite/shared';

vi.mock('../src/config/db', () => ({ query: vi.fn(), getClient: vi.fn(), default: {} }));
vi.mock('../src/config/kafka', () => ({ publishEvent: vi.fn().mockResolvedValue(undefined) }));

const { query } = await import('../src/config/db');
const { publishEvent } = await import('../src/config/kafka');
const {
  handlePaymentSucceeded,
  handlePaymentFailed,
  handlePaymentRefunded,
  handlePaymentExpired,
  PAYMENT_TOPIC_HANDLERS,
} = await import('../src/events/paymentHandlers');

function event(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    paymentId: 'pay-1',
    orderId: 'order-1',
    userId: 'user-1',
    restaurantId: 'rest-1',
    amount: 220,
    method: PaymentMethod.CARD,
    timestamp: '2026-09-17T00:00:00.000Z',
    ...overrides,
  });
}

/** The (to, from[]) a conditional payment_status update was issued with. */
function lastStatusUpdate() {
  const call = vi.mocked(query).mock.calls.at(-1)!;
  const [to, orderId, from] = call[1] as [string, string, string[]];
  return { sql: String(call[0]), to, orderId, from };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(query).mockResolvedValue([{ id: 'order-1' }] as never);
});

describe('mirroring payment outcomes onto the order', () => {
  it('marks the order paid on payment.succeeded', async () => {
    expect(await handlePaymentSucceeded(event())).toBe(true);

    const update = lastStatusUpdate();
    expect(update.to).toBe(PaymentStatus.PAID);
    expect(update.orderId).toBe('order-1');
    // A retry after a decline has to be able to land as paid.
    expect(update.from.sort()).toEqual([PaymentStatus.FAILED, PaymentStatus.PENDING].sort());
  });

  it('marks the order failed on payment.failed, only from pending', async () => {
    await handlePaymentFailed(event());

    const update = lastStatusUpdate();
    expect(update.to).toBe(PaymentStatus.FAILED);
    // Never from paid: a late, out-of-order failure must not undo a success.
    expect(update.from).toEqual([PaymentStatus.PENDING]);
  });

  it('marks the order refunded on payment.refunded, only from paid', async () => {
    await handlePaymentRefunded(event());

    const update = lastStatusUpdate();
    expect(update.to).toBe(PaymentStatus.REFUNDED);
    expect(update.from).toEqual([PaymentStatus.PAID]);
  });

  // Conditional updates are what make redelivery safe: the second time, the
  // row is no longer in the "from" state and nothing matches.
  it('reports a redelivered event as a no-op', async () => {
    vi.mocked(query).mockResolvedValue([] as never);

    expect(await handlePaymentSucceeded(event())).toBe(false);
  });

  it('only ever touches payment_status, never the order status', async () => {
    await handlePaymentSucceeded(event());

    expect(lastStatusUpdate().sql).not.toMatch(/SET status/);
  });
});

describe('handlePaymentExpired', () => {
  it('cancels a pending order and announces it', async () => {
    vi.mocked(query).mockResolvedValue([{ id: 'order-1', user_id: 'user-1', restaurant_id: 'rest-1' }] as never);

    expect(await handlePaymentExpired(event())).toBe(true);

    const [sql, params] = vi.mocked(query).mock.calls[0];
    expect(String(sql)).toContain('status = $4');
    expect(params).toEqual([
      OrderStatus.CANCELLED,
      PaymentStatus.FAILED,
      'order-1',
      OrderStatus.PENDING,
      [PaymentStatus.PENDING, PaymentStatus.FAILED],
    ]);
    // payment-service and the restaurant both learn the order is gone.
    expect(publishEvent).toHaveBeenCalledWith(
      KAFKA_TOPICS.ORDER_CANCELLED,
      expect.objectContaining({ orderId: 'order-1', status: OrderStatus.CANCELLED })
    );
  });

  // If the restaurant already moved the order on, cancelling it underneath
  // them would be worse than a late payment.
  it('leaves an order that is no longer pending alone', async () => {
    vi.mocked(query).mockResolvedValue([] as never);

    expect(await handlePaymentExpired(event())).toBe(false);
    expect(publishEvent).not.toHaveBeenCalled();
  });

  // payment-service already told the customer why; a second, vaguer
  // "order cancelled" from here would be a duplicate.
  it('does not send its own customer notification', async () => {
    vi.mocked(query).mockResolvedValue([{ id: 'order-1', user_id: 'user-1', restaurant_id: 'rest-1' }] as never);

    await handlePaymentExpired(event());

    expect(publishEvent).not.toHaveBeenCalledWith(KAFKA_TOPICS.NOTIFICATION_SEND, expect.anything());
  });

  it('survives a failed publish', async () => {
    vi.mocked(query).mockResolvedValue([{ id: 'order-1', user_id: 'user-1', restaurant_id: 'rest-1' }] as never);
    vi.mocked(publishEvent).mockRejectedValueOnce(new Error('broker down'));

    await expect(handlePaymentExpired(event())).resolves.toBe(true);
  });
});

describe('malformed events', () => {
  it.each([
    ['unparseable JSON', '{nope'],
    ['a missing orderId', JSON.stringify({ paymentId: 'pay-1' })],
    ['null', 'null'],
  ])('ignores %s without touching the database', async (_label, raw) => {
    for (const handler of Object.values(PAYMENT_TOPIC_HANDLERS)) {
      await expect(handler(raw)).resolves.toBe(false);
    }
    expect(query).not.toHaveBeenCalled();
  });
});

describe('topic wiring', () => {
  it('handles exactly the four payment topics', () => {
    expect(Object.keys(PAYMENT_TOPIC_HANDLERS).sort()).toEqual(
      [
        KAFKA_TOPICS.PAYMENT_SUCCEEDED,
        KAFKA_TOPICS.PAYMENT_FAILED,
        KAFKA_TOPICS.PAYMENT_REFUNDED,
        KAFKA_TOPICS.PAYMENT_EXPIRED,
      ].sort()
    );
  });
});
