import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Response } from 'express';
import { KAFKA_TOPICS, PaymentMethod, PaymentRecordStatus, UserRole } from '@quickbite/shared';

vi.mock('../src/config/db', () => ({ query: vi.fn(), getClient: vi.fn(), default: {} }));
vi.mock('../src/config/kafka', () => ({ publishEvent: vi.fn().mockResolvedValue(undefined) }));
// The real gateway is pure and fast, so it runs for real; charge is wrapped
// only so individual tests can make it throw or race.
vi.mock('../src/gateway/simulatedGateway', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/gateway/simulatedGateway')>();
  return { ...actual, charge: vi.fn(actual.charge) };
});

const { query } = await import('../src/config/db');
const { publishEvent } = await import('../src/config/kafka');
const gateway = await import('../src/gateway/simulatedGateway');
const { payForOrder, getPaymentForOrder, getTestInstruments } = await import(
  '../src/controllers/payment.controller'
);
const { MAX_ATTEMPTS } = await import('../src/payments');

const ORDER_ID = '11111111-1111-4111-8111-111111111111';
const CUSTOMER = { userId: '22222222-2222-4222-8222-222222222222', email: 'c@test.com', role: UserRole.CUSTOMER };
const STRANGER = { userId: '33333333-3333-4333-8333-333333333333', email: 's@test.com', role: UserRole.CUSTOMER };

const inFuture = () => new Date(Date.now() + 10 * 60_000).toISOString();

/**
 * A single payments row plus a query() that interprets the controller's SQL
 * against it, honouring each statement's WHERE conditions. This is what lets
 * the concurrency and race tests mean something: two requests really do
 * compete for the one row, the way they would in Postgres.
 */
function fakePayments(overrides: Record<string, unknown> = {}) {
  const row: Record<string, any> = {
    id: 'pay-1',
    order_id: ORDER_ID,
    user_id: CUSTOMER.userId,
    restaurant_id: 'rest-1',
    amount: '220.00',
    currency: 'INR',
    method: PaymentMethod.CARD,
    status: PaymentRecordStatus.AWAITING_PAYMENT,
    provider: 'simulated',
    provider_ref: null,
    refund_ref: null,
    card_brand: null,
    card_last4: null,
    upi_vpa_masked: null,
    failure_reason: null,
    attempts: 0,
    expires_at: inFuture(),
    captured_at: null,
    refunded_at: null,
    created_at: '2026-09-17T00:00:00Z',
    updated_at: '2026-09-17T00:00:00Z',
    ...overrides,
  };

  vi.mocked(query).mockImplementation(async (text: string, params: any[] = []) => {
    if (text.startsWith('SELECT * FROM payments WHERE order_id')) {
      return (params[0] === row.order_id ? [{ ...row }] : []) as never;
    }
    if (text.includes('attempts = attempts + 1')) {
      const [to, id, from, max] = params;
      const open = id === row.id && from.includes(row.status) && new Date(row.expires_at) > new Date() && row.attempts < max;
      if (!open) return [] as never;
      Object.assign(row, { status: to, attempts: row.attempts + 1 });
      return [{ ...row }] as never;
    }
    if (text.includes('refund_ref = $3')) {
      const [to, providerRef, refundRef, brand, last4, vpa, id] = params;
      if (id !== row.id) return [] as never;
      Object.assign(row, { status: to, provider_ref: providerRef, refund_ref: refundRef, card_brand: brand, card_last4: last4, upi_vpa_masked: vpa });
      return [{ ...row }] as never;
    }
    if (text.includes('provider_ref = $2, card_brand')) {
      const [to, providerRef, brand, last4, vpa, id, expected] = params;
      if (id !== row.id || row.status !== expected) return [] as never;
      Object.assign(row, { status: to, provider_ref: providerRef, card_brand: brand, card_last4: last4, upi_vpa_masked: vpa, failure_reason: null });
      return [{ ...row }] as never;
    }
    if (text.includes('failure_reason = $2, card_brand')) {
      const [to, reason, brand, last4, vpa, id, expected] = params;
      if (id !== row.id || row.status !== expected) return [] as never;
      Object.assign(row, { status: to, failure_reason: reason, card_brand: brand, card_last4: last4, upi_vpa_masked: vpa });
      return [{ ...row }] as never;
    }
    if (text.includes('failure_reason = $2, updated_at')) {
      const [to, reason, id, expected] = params;
      if (id !== row.id || row.status !== expected) return [] as never;
      Object.assign(row, { status: to, failure_reason: reason });
      return [{ ...row }] as never;
    }
    throw new Error(`fake db: unexpected SQL: ${text.slice(0, 60)}`);
  });

  return row;
}

function mockResponse() {
  let statusCode = 200;
  let payload: any;
  const res = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(data: unknown) {
      payload = data;
      return this;
    },
  } as unknown as Response;
  return { res, status: () => statusCode, body: () => payload };
}

function request(body: unknown, user = CUSTOMER, orderId = ORDER_ID) {
  return { body, params: { orderId }, query: {}, user } as any;
}

const GOOD_CARD = { method: 'card', card: { number: '4111 1111 1111 1111', expiry: '12/30', cvv: '987' } };
const DECLINED_CARD = { method: 'card', card: { number: '4000 0000 0000 0002', expiry: '12/30', cvv: '987' } };

async function pay(body: unknown, user = CUSTOMER) {
  const r = mockResponse();
  await payForOrder(request(body, user), r.res);
  return r;
}

function published(topic: string) {
  return vi.mocked(publishEvent).mock.calls.filter(([t]) => t === topic).map(([, payload]) => payload as any);
}

beforeEach(() => vi.clearAllMocks());

describe('paying successfully', () => {
  it('captures a card payment and returns the public payment', async () => {
    const row = fakePayments();

    const { status, body } = await pay(GOOD_CARD);

    expect(status()).toBe(200);
    expect(body().data).toMatchObject({
      status: PaymentRecordStatus.CAPTURED,
      cardBrand: 'Visa',
      cardLast4: '1111',
      amount: 220,
      attempts: 1,
      testMode: true,
    });
    expect(row.status).toBe(PaymentRecordStatus.CAPTURED);
    expect(row.provider_ref).toMatch(/^pay_sim_/);
  });

  it('captures a UPI payment with a masked id', async () => {
    fakePayments({ method: PaymentMethod.UPI });

    const { status, body } = await pay({ method: 'upi', upi: { vpa: 'success@quickbite' } });

    expect(status()).toBe(200);
    expect(body().data.upiVpaMasked).toBe('su*****@quickbite');
  });

  it('announces the capture and tells the customer', async () => {
    fakePayments();

    await pay(GOOD_CARD);

    expect(published(KAFKA_TOPICS.PAYMENT_SUCCEEDED)).toEqual([
      expect.objectContaining({ orderId: ORDER_ID, amount: 220, method: PaymentMethod.CARD }),
    ]);
    expect(published(KAFKA_TOPICS.NOTIFICATION_SEND)[0]).toMatchObject({
      userId: CUSTOMER.userId,
      type: 'payment',
      title: 'Payment received',
    });
  });

  // Internal references and other people's ids have no business in a client.
  it('keeps provider references and internal ids out of the response', async () => {
    fakePayments();

    const { body } = await pay(GOOD_CARD);

    const serialised = JSON.stringify(body());
    expect(serialised).not.toContain('pay_sim_');
    expect(body().data).not.toHaveProperty('restaurant_id');
    expect(body().data).not.toHaveProperty('user_id');
  });

  it('takes the amount from the stored payment, never the request', async () => {
    fakePayments({ amount: '220.00' });

    const { body } = await pay({ ...GOOD_CARD, amount: 1 });

    expect(body().data.amount).toBe(220);
    expect(published(KAFKA_TOPICS.PAYMENT_SUCCEEDED)[0].amount).toBe(220);
  });
});

describe('declines and retries', () => {
  it('returns 402 with the updated payment on a decline', async () => {
    const row = fakePayments();

    const { status, body } = await pay(DECLINED_CARD);

    expect(status()).toBe(402);
    expect(body().error).toMatch(/declined/i);
    expect(body().data).toMatchObject({
      status: PaymentRecordStatus.FAILED,
      attempts: 1,
      attemptsRemaining: MAX_ATTEMPTS - 1,
    });
    expect(row.failure_reason).toMatch(/declined/i);
    expect(published(KAFKA_TOPICS.PAYMENT_FAILED)).toHaveLength(1);
  });

  it('lets a declined payment be retried and succeed', async () => {
    const row = fakePayments();

    await pay(DECLINED_CARD);
    const { status } = await pay(GOOD_CARD);

    expect(status()).toBe(200);
    expect(row.status).toBe(PaymentRecordStatus.CAPTURED);
    expect(row.attempts).toBe(2);
    // A stale reason must not linger on a successful payment.
    expect(row.failure_reason).toBeNull();
  });

  it(`stops accepting attempts after ${MAX_ATTEMPTS}`, async () => {
    fakePayments({ status: PaymentRecordStatus.FAILED, attempts: MAX_ATTEMPTS });

    const { status, body } = await pay(GOOD_CARD);

    expect(status()).toBe(409);
    expect(body().error).toMatch(/Too many failed attempts/);
    expect(gateway.charge).not.toHaveBeenCalled();
  });
});

describe('input that never reaches the gateway', () => {
  // Typos and non-test cards are the customer's to fix; burning one of their
  // limited attempts on them would be unfair.
  it('refuses a real card without consuming an attempt', async () => {
    const row = fakePayments();

    const { status, body } = await pay({ method: 'card', card: { number: '4242424242424242', expiry: '12/30', cvv: '987' } });

    expect(status()).toBe(400);
    expect(body().error).toMatch(/Test mode only accepts/);
    expect(row.attempts).toBe(0);
    expect(row.status).toBe(PaymentRecordStatus.AWAITING_PAYMENT);
    expect(gateway.charge).not.toHaveBeenCalled();
  });

  it.each([
    ['no method', { card: GOOD_CARD.card }],
    ['an unknown method', { method: 'crypto', wallet: 'x' }],
    ['a card with no CVV', { method: 'card', card: { number: '4111111111111111', expiry: '12/30' } }],
    ['UPI with no id', { method: 'upi', upi: {} }],
    ['an oversized field', { method: 'card', card: { number: '4'.repeat(40), expiry: '12/30', cvv: '987' } }],
  ])('400s on %s', async (_label, body) => {
    fakePayments();

    const { status } = await pay(body);

    expect(status()).toBe(400);
  });

  it('400s when paying by a different method than the order chose', async () => {
    fakePayments({ method: PaymentMethod.CARD });

    const { status, body } = await pay({ method: 'upi', upi: { vpa: 'success@quickbite' } });

    expect(status()).toBe(400);
    expect(body().error).toMatch(/by card/);
  });

  // Nothing about the card beyond brand and last four may reach the database.
  it('never sends the full card number or the CVV to the database', async () => {
    fakePayments();

    await pay(GOOD_CARD);
    await pay(DECLINED_CARD);

    const allParams = JSON.stringify(vi.mocked(query).mock.calls.map(([, params]) => params));
    expect(allParams).not.toContain('4111111111111111');
    expect(allParams).not.toContain('4000000000000002');
    expect(allParams).not.toContain('987');
    expect(allParams).not.toContain('12/30');
  });
});

describe('whose payment and in what state', () => {
  // Someone else's payment is indistinguishable from one that does not exist.
  it('404s for another customer’s payment', async () => {
    const row = fakePayments();

    const { status } = await pay(GOOD_CARD, STRANGER);

    expect(status()).toBe(404);
    expect(row.status).toBe(PaymentRecordStatus.AWAITING_PAYMENT);
  });

  it('404s for a malformed order id without querying', async () => {
    fakePayments();
    const r = mockResponse();

    await payForOrder(request(GOOD_CARD, CUSTOMER, 'not-a-uuid'), r.res);

    expect(r.status()).toBe(404);
    expect(query).not.toHaveBeenCalled();
  });

  it.each([
    [PaymentRecordStatus.CAPTURED, /already been paid/],
    [PaymentRecordStatus.PROCESSING, /already in progress/],
    [PaymentRecordStatus.EXPIRED, /window .* has closed/],
    [PaymentRecordStatus.REFUNDED, /refunded/],
    [PaymentRecordStatus.CANCELLED, /cancelled/],
    [PaymentRecordStatus.COD_PENDING, /cash on delivery/],
  ])('409s paying a %s payment', async (paymentStatus, message) => {
    fakePayments({ status: paymentStatus });

    const { status, body } = await pay(GOOD_CARD);

    expect(status()).toBe(409);
    expect(body().error).toMatch(message);
    expect(gateway.charge).not.toHaveBeenCalled();
  });

  // Between the deadline passing and the sweep running, the row still says
  // awaiting_payment. The lock re-checks expiry itself rather than trusting that.
  it('refuses a payment whose window has passed before the sweep catches it', async () => {
    fakePayments({ expires_at: new Date(Date.now() - 1000).toISOString() });

    const { status } = await pay(GOOD_CARD);

    expect(status()).toBe(409);
    expect(gateway.charge).not.toHaveBeenCalled();
  });
});

describe('concurrency', () => {
  // The double-click, or the same checkout open in two tabs.
  it('charges exactly once when two payments race', async () => {
    const row = fakePayments();

    const [a, b] = await Promise.all([pay(GOOD_CARD), pay(GOOD_CARD)]);

    expect([a.status(), b.status()].sort()).toEqual([200, 409]);
    expect(gateway.charge).toHaveBeenCalledTimes(1);
    expect(row.attempts).toBe(1);
    expect(published(KAFKA_TOPICS.PAYMENT_SUCCEEDED)).toHaveLength(1);
  });

  // The order is cancelled while the charge is in flight: the money was taken
  // but the order no longer exists, so it goes straight back.
  it('refunds immediately when the order is cancelled mid-charge', async () => {
    const row = fakePayments();
    const actual = await vi.importActual<typeof import('../src/gateway/simulatedGateway')>('../src/gateway/simulatedGateway');
    vi.mocked(gateway.charge).mockImplementationOnce(async (instrument, amount) => {
      row.status = PaymentRecordStatus.CANCELLED; // order.cancelled lands meanwhile
      return actual.charge(instrument, amount);
    });

    const { status, body } = await pay(GOOD_CARD);

    expect(status()).toBe(409);
    expect(body().error).toMatch(/refunded/);
    expect(row.status).toBe(PaymentRecordStatus.REFUNDED);
    expect(row.refund_ref).toMatch(/^rfnd_sim_/);
    expect(published(KAFKA_TOPICS.PAYMENT_REFUNDED)).toHaveLength(1);
    expect(published(KAFKA_TOPICS.PAYMENT_SUCCEEDED)).toHaveLength(0);
  });
});

describe('gateway failure', () => {
  // The gateway erroring is not a decline. The customer must not be left
  // stuck in `processing`, unable to retry.
  it('releases the payment as retryable and 502s', async () => {
    const row = fakePayments();
    vi.mocked(gateway.charge).mockRejectedValueOnce(new Error('gateway timeout'));

    const { status, body } = await pay(GOOD_CARD);

    expect(status()).toBe(502);
    expect(body().error).toMatch(/not been charged/);
    expect(row.status).toBe(PaymentRecordStatus.FAILED);

    const retry = await pay(GOOD_CARD);
    expect(retry.status()).toBe(200);
  });
});

describe('getPaymentForOrder', () => {
  it('returns the caller’s payment', async () => {
    fakePayments();
    const r = mockResponse();

    await getPaymentForOrder(request({}), r.res);

    expect(r.status()).toBe(200);
    expect(r.body().data).toMatchObject({ orderId: ORDER_ID, status: PaymentRecordStatus.AWAITING_PAYMENT });
  });

  it('404s for someone else', async () => {
    fakePayments();
    const r = mockResponse();

    await getPaymentForOrder(request({}, STRANGER), r.res);

    expect(r.status()).toBe(404);
  });

  // Right after checkout the record may not exist yet; the client retries this.
  it('404s while the payment has not been created yet', async () => {
    vi.mocked(query).mockResolvedValue([] as never);
    const r = mockResponse();

    await getPaymentForOrder(request({}), r.res);

    expect(r.status()).toBe(404);
  });
});

describe('getTestInstruments', () => {
  it('lists succeeding and declining instruments for both methods', () => {
    const r = mockResponse();

    getTestInstruments({} as any, r.res);

    const list = r.body().data as { method: string; outcome: string }[];
    for (const method of [PaymentMethod.CARD, PaymentMethod.UPI]) {
      expect(list.some((i) => i.method === method && i.outcome === 'success')).toBe(true);
      expect(list.some((i) => i.method === method && i.outcome === 'declined')).toBe(true);
    }
  });
});
