import { describe, it, expect, vi, beforeEach } from 'vitest';
import { KAFKA_TOPICS, PaymentMethod, PaymentRecordStatus } from '@quickbite/shared';

vi.mock('../src/config/db', () => ({ query: vi.fn(), getClient: vi.fn(), default: {} }));
vi.mock('../src/config/kafka', () => ({ publishEvent: vi.fn().mockResolvedValue(undefined) }));

const { query } = await import('../src/config/db');
const { publishEvent } = await import('../src/config/kafka');
const { handleOrderPlaced, handleOrderDelivered, handleOrderCancelled } = await import('../src/events/handlers');
const { sweepExpiredPayments, sweepStuckProcessing } = await import('../src/jobs/expirySweeper');
const { PAYMENT_WINDOW_MINUTES, PROCESSING_TIMEOUT_SECONDS } = await import('../src/payments');

function paymentRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'pay-1',
    order_id: 'order-1',
    user_id: 'user-1',
    restaurant_id: 'rest-1',
    amount: '220.00',
    method: PaymentMethod.CARD,
    status: PaymentRecordStatus.CAPTURED,
    provider_ref: 'pay_sim_abc',
    card_brand: 'Visa',
    card_last4: '1111',
    upi_vpa_masked: null,
    failure_reason: null,
    attempts: 1,
    ...overrides,
  };
}

function placed(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    orderId: 'order-1',
    userId: 'user-1',
    restaurantId: 'rest-1',
    items: [],
    totalAmount: 220,
    deliveryAddress: { street: '1', city: 'Pune', pincode: '1' },
    paymentMethod: PaymentMethod.CARD,
    timestamp: '2026-09-17T00:00:00Z',
    ...overrides,
  });
}

const statusEvent = (orderId = 'order-1') =>
  JSON.stringify({ orderId, userId: 'user-1', restaurantId: 'rest-1', status: 'x', timestamp: 'x' });

function published(topic: string) {
  return vi.mocked(publishEvent).mock.calls.filter(([t]) => t === topic).map(([, p]) => p as any);
}

beforeEach(() => vi.clearAllMocks());

describe('handleOrderPlaced', () => {
  it('opens a card payment awaiting payment, with an expiry', async () => {
    vi.mocked(query).mockResolvedValue([{ id: 'pay-1' }] as never);

    expect(await handleOrderPlaced(placed())).toBe('created');

    const [sql, params] = vi.mocked(query).mock.calls[0];
    expect(String(sql)).toContain('ON CONFLICT (order_id) DO NOTHING');
    expect(params).toEqual([
      'order-1',
      'user-1',
      'rest-1',
      220,
      PaymentMethod.CARD,
      PaymentRecordStatus.AWAITING_PAYMENT,
      false, // not cash, so an expiry is set
      PAYMENT_WINDOW_MINUTES,
    ]);
  });

  it('opens a cash payment that never expires', async () => {
    vi.mocked(query).mockResolvedValue([{ id: 'pay-1' }] as never);

    await handleOrderPlaced(placed({ paymentMethod: PaymentMethod.COD }));

    const params = vi.mocked(query).mock.calls[0][1]!;
    expect(params[5]).toBe(PaymentRecordStatus.COD_PENDING);
    expect(params[6]).toBe(true);
  });

  // Orders placed before payments existed carry no method; they were all cash.
  it('treats an event with no payment method as cash', async () => {
    vi.mocked(query).mockResolvedValue([{ id: 'pay-1' }] as never);

    await handleOrderPlaced(placed({ paymentMethod: undefined }));

    expect(vi.mocked(query).mock.calls[0][1]![4]).toBe(PaymentMethod.COD);
  });

  // Kafka redelivers. The unique order_id makes the second insert a no-op.
  it('reports a redelivered order.placed as a duplicate', async () => {
    vi.mocked(query).mockResolvedValue([] as never);

    expect(await handleOrderPlaced(placed())).toBe('duplicate');
  });

  it.each([
    ['unparseable JSON', '{nope'],
    ['a missing orderId', placed({ orderId: undefined })],
    ['a missing userId', placed({ userId: undefined })],
    ['a non-numeric total', placed({ totalAmount: '220' })],
    ['a negative total', placed({ totalAmount: -5 })],
  ])('ignores %s', async (_label, raw) => {
    expect(await handleOrderPlaced(raw)).toBe('ignored');
    expect(query).not.toHaveBeenCalled();
  });
});

describe('handleOrderDelivered', () => {
  it('marks cash collected and announces it without a second notification', async () => {
    vi.mocked(query).mockResolvedValue([paymentRow({ method: PaymentMethod.COD })] as never);

    expect(await handleOrderDelivered(statusEvent())).toBe('captured');

    const params = vi.mocked(query).mock.calls[0][1]!;
    expect(params).toEqual([PaymentRecordStatus.CAPTURED, 'order-1', PaymentRecordStatus.COD_PENDING]);
    expect(published(KAFKA_TOPICS.PAYMENT_SUCCEEDED)).toHaveLength(1);
    // The customer already heard "delivered"; "your cash was received" is noise.
    expect(published(KAFKA_TOPICS.NOTIFICATION_SEND)).toHaveLength(0);
  });

  // An online payment is already captured, so delivery changes nothing.
  it('does nothing for an order that was not cash', async () => {
    vi.mocked(query).mockResolvedValue([] as never);

    expect(await handleOrderDelivered(statusEvent())).toBe('noop');
    expect(publishEvent).not.toHaveBeenCalled();
  });
});

describe('handleOrderCancelled', () => {
  function arrange(capturedRows: unknown[], refundRows: unknown[], closedRows: unknown[] = []) {
    vi.mocked(query).mockImplementation(async (text: string) => {
      if (text.startsWith('SELECT * FROM payments')) return capturedRows as never;
      if (text.includes('refund_ref')) return refundRows as never;
      if (text.includes('status = ANY')) return closedRows as never;
      return [] as never;
    });
  }

  it('refunds a captured online payment and tells the customer', async () => {
    arrange([paymentRow()], [paymentRow({ status: PaymentRecordStatus.REFUNDED })]);

    expect(await handleOrderCancelled(statusEvent())).toBe('refunded');

    expect(published(KAFKA_TOPICS.PAYMENT_REFUNDED)).toEqual([expect.objectContaining({ orderId: 'order-1', amount: 220 })]);
    expect(published(KAFKA_TOPICS.NOTIFICATION_SEND)[0]).toMatchObject({
      title: 'Refund issued',
      message: expect.stringContaining('Visa •••• 1111'),
    });
  });

  // Only an online payment can be captured before delivery.
  it('never looks for cash to refund', async () => {
    arrange([], []);

    await handleOrderCancelled(statusEvent());

    const params = vi.mocked(query).mock.calls[0][1]!;
    expect(params).toContain(PaymentMethod.COD);
    expect(String(vi.mocked(query).mock.calls[0][0])).toContain('method <> $3');
  });

  // The refund UPDATE is conditional on still being captured, so a redelivered
  // cancellation cannot refund twice.
  it('does not refund twice when the event is redelivered', async () => {
    arrange([paymentRow()], []);

    expect(await handleOrderCancelled(statusEvent())).toBe('noop');
    expect(published(KAFKA_TOPICS.PAYMENT_REFUNDED)).toHaveLength(0);
  });

  it('closes an unpaid payment without announcing a refund', async () => {
    arrange([], [], [{ id: 'pay-1' }]);

    expect(await handleOrderCancelled(statusEvent())).toBe('cancelled');

    const closeCall = vi.mocked(query).mock.calls.find(([t]) => String(t).includes('status = ANY'))!;
    expect(closeCall[1]![0]).toBe(PaymentRecordStatus.CANCELLED);
    // Includes PROCESSING, which is how a mid-charge cancel is detected.
    expect(closeCall[1]![2]).toEqual(
      expect.arrayContaining([
        PaymentRecordStatus.AWAITING_PAYMENT,
        PaymentRecordStatus.FAILED,
        PaymentRecordStatus.PROCESSING,
        PaymentRecordStatus.COD_PENDING,
      ])
    );
    expect(publishEvent).not.toHaveBeenCalled();
  });

  // Cancellation caused by expiry arrives after the payment already expired.
  it('is a no-op for a payment that is already closed', async () => {
    arrange([], [], []);

    expect(await handleOrderCancelled(statusEvent())).toBe('noop');
  });

  it('ignores a malformed event', async () => {
    expect(await handleOrderCancelled('{nope')).toBe('ignored');
    expect(query).not.toHaveBeenCalled();
  });
});

describe('expiry sweep', () => {
  it('expires unpaid and failed payments past their window, announcing each', async () => {
    vi.mocked(query).mockResolvedValue([
      paymentRow({ id: 'pay-1', order_id: 'order-1', status: PaymentRecordStatus.EXPIRED }),
      paymentRow({ id: 'pay-2', order_id: 'order-2', status: PaymentRecordStatus.EXPIRED }),
    ] as never);

    expect(await sweepExpiredPayments()).toBe(2);

    const [sql, params] = vi.mocked(query).mock.calls[0];
    expect(String(sql)).toContain('expires_at < NOW()');
    expect(params).toEqual([
      PaymentRecordStatus.EXPIRED,
      [PaymentRecordStatus.AWAITING_PAYMENT, PaymentRecordStatus.FAILED],
    ]);
    expect(published(KAFKA_TOPICS.PAYMENT_EXPIRED).map((e) => e.orderId)).toEqual(['order-1', 'order-2']);
    expect(published(KAFKA_TOPICS.NOTIFICATION_SEND)[0].message).toMatch(/not been charged/);
  });

  // Captured, refunded or cash payments must never be expired.
  it('only ever targets unpaid statuses', async () => {
    vi.mocked(query).mockResolvedValue([] as never);

    await sweepExpiredPayments();

    const targeted = vi.mocked(query).mock.calls[0][1]![1] as string[];
    expect(targeted).not.toContain(PaymentRecordStatus.CAPTURED);
    expect(targeted).not.toContain(PaymentRecordStatus.COD_PENDING);
    expect(targeted).not.toContain(PaymentRecordStatus.PROCESSING);
  });

  it('announces nothing when nothing expired', async () => {
    vi.mocked(query).mockResolvedValue([] as never);

    expect(await sweepExpiredPayments()).toBe(0);
    expect(publishEvent).not.toHaveBeenCalled();
  });

  it('releases payments stuck in processing past the timeout as retryable', async () => {
    vi.mocked(query).mockResolvedValue([{ id: 'pay-1' }] as never);

    expect(await sweepStuckProcessing()).toBe(1);

    const params = vi.mocked(query).mock.calls[0][1]!;
    expect(params[0]).toBe(PaymentRecordStatus.FAILED);
    expect(params[1]).toMatch(/not been charged/);
    expect(params[2]).toBe(PaymentRecordStatus.PROCESSING);
    expect(params[3]).toBe(PROCESSING_TIMEOUT_SECONDS);
  });
});
