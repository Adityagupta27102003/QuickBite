import { describe, it, expect, vi, beforeEach } from 'vitest';
import { OrderStatus, KAFKA_TOPICS, PaymentMethod } from '@quickbite/shared';
import { mockResponse, mockRequest, mockPgClient, CUSTOMER } from './helpers';

// Mocked before importing the controller: the real db module builds a pg Pool
// from DATABASE_URL at import time.
vi.mock('../src/config/db', () => ({
  query: vi.fn(),
  getClient: vi.fn(),
  default: {},
}));
vi.mock('../src/config/kafka', () => ({
  publishEvent: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../src/utils/restaurantClient', () => ({
  getRestaurant: vi.fn(),
  getMenuItems: vi.fn(),
}));

const { getClient } = await import('../src/config/db');
const { publishEvent } = await import('../src/config/kafka');
const { getRestaurant, getMenuItems } = await import('../src/utils/restaurantClient');
const { placeOrder } = await import('../src/controllers/order.controller');

const RESTAURANT = {
  _id: 'rest-1',
  ownerId: 'owner-1',
  isOpen: true,
  deliveryFee: 40,
  minOrderAmount: 100,
  address: { city: 'Pune' },
};

const MENU = [
  { _id: 'item-1', name: 'Margherita Pizza', price: 250, isAvailable: true },
  { _id: 'item-2', name: 'Garlic Bread', price: 120, isAvailable: true },
  { _id: 'item-3', name: 'Sold Out Pasta', price: 300, isAvailable: false },
];

const PUNE_ADDRESS = { street: '1 Main St', city: 'Pune', pincode: '411001' };

/** A valid order body, with fields overridable per test. */
function orderBody(overrides: Record<string, unknown> = {}) {
  return {
    restaurantId: 'rest-1',
    items: [{ menuItemId: 'item-1', quantity: 2 }],
    deliveryAddress: PUNE_ADDRESS,
    ...overrides,
  };
}

/** Wires up a successful INSERT path and returns the captured pg client. */
function arrangeSuccessfulInsert(orderId = 'order-abc') {
  const { client, calls } = mockPgClient((text) =>
    text.includes('INSERT INTO orders') ? { rows: [{ id: orderId }] } : { rows: [] }
  );
  vi.mocked(getClient).mockResolvedValue(client as never);
  return { client, calls };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getRestaurant).mockResolvedValue(RESTAURANT as never);
  vi.mocked(getMenuItems).mockResolvedValue(MENU as never);
});

describe('placeOrder - pricing', () => {
  // The client sends only menuItemId and quantity. If a price from the request
  // body could reach the total, a customer could set their own prices.
  it('prices from the menu and ignores any price in the request', async () => {
    const { client } = arrangeSuccessfulInsert();
    const req = mockRequest({
      user: CUSTOMER,
      body: orderBody({
        items: [{ menuItemId: 'item-1', quantity: 2, price: 1, totalAmount: 1 }],
      }),
    });
    const { res, status, body } = mockResponse();

    await placeOrder(req, res);

    expect(status()).toBe(201);
    // 2 x 250 menu price + 40 delivery, not the 1 the client asked for.
    expect(body().data.totalAmount).toBe(540);
    expect(body().data.items[0].price).toBe(250);

    const insert = client.query.mock.calls.find(([text]) =>
      String(text).includes('INSERT INTO orders')
    );
    expect(insert?.[1]).toContain(540);
  });

  it('sums multiple line items with their quantities', async () => {
    arrangeSuccessfulInsert();
    const req = mockRequest({
      user: CUSTOMER,
      body: orderBody({
        items: [
          { menuItemId: 'item-1', quantity: 2 }, // 500
          { menuItemId: 'item-2', quantity: 3 }, // 360
        ],
      }),
    });
    const { res, status, body } = mockResponse();

    await placeOrder(req, res);

    expect(status()).toBe(201);
    expect(body().data.totalAmount).toBe(500 + 360 + 40);
  });

  it('adds the delivery fee on top of the subtotal', async () => {
    arrangeSuccessfulInsert();
    vi.mocked(getRestaurant).mockResolvedValue({ ...RESTAURANT, deliveryFee: 0 } as never);
    const req = mockRequest({ user: CUSTOMER, body: orderBody() });
    const { res, body } = mockResponse();

    await placeOrder(req, res);

    expect(body().data.totalAmount).toBe(500);
  });

  it('starts the order as pending', async () => {
    arrangeSuccessfulInsert();
    const req = mockRequest({ user: CUSTOMER, body: orderBody() });
    const { res, body } = mockResponse();

    await placeOrder(req, res);

    expect(body().data.status).toBe(OrderStatus.PENDING);
  });
});

describe('placeOrder - city restriction', () => {
  it('rejects a delivery address in a different city', async () => {
    const req = mockRequest({
      user: CUSTOMER,
      body: orderBody({ deliveryAddress: { ...PUNE_ADDRESS, city: 'Mumbai' } }),
    });
    const { res, status, body } = mockResponse();

    await placeOrder(req, res);

    expect(status()).toBe(409);
    expect(body().error).toContain('Pune');
    expect(getClient).not.toHaveBeenCalled();
  });

  // A trailing space or different casing is the same city to a human, and the
  // comparison must agree or valid orders get rejected.
  it.each(['pune', 'PUNE', '  Pune  ', 'pUnE'])('accepts the city written as %s', async (city) => {
    arrangeSuccessfulInsert();
    const req = mockRequest({
      user: CUSTOMER,
      body: orderBody({ deliveryAddress: { ...PUNE_ADDRESS, city } }),
    });
    const { res, status } = mockResponse();

    await placeOrder(req, res);

    expect(status()).toBe(201);
  });

  it('does not treat a city that merely starts the same as a match', async () => {
    const req = mockRequest({
      user: CUSTOMER,
      body: orderBody({ deliveryAddress: { ...PUNE_ADDRESS, city: 'Punexyz' } }),
    });
    const { res, status } = mockResponse();

    await placeOrder(req, res);

    expect(status()).toBe(409);
  });
});

describe('placeOrder - restaurant and menu state', () => {
  it('404s for an unknown restaurant', async () => {
    vi.mocked(getRestaurant).mockResolvedValue(null);
    const req = mockRequest({ user: CUSTOMER, body: orderBody() });
    const { res, status, body } = mockResponse();

    await placeOrder(req, res);

    expect(status()).toBe(404);
    expect(body().error).toMatch(/not found/i);
  });

  it('409s when the restaurant is closed', async () => {
    vi.mocked(getRestaurant).mockResolvedValue({ ...RESTAURANT, isOpen: false } as never);
    const req = mockRequest({ user: CUSTOMER, body: orderBody() });
    const { res, status, body } = mockResponse();

    await placeOrder(req, res);

    expect(status()).toBe(409);
    expect(body().error).toMatch(/closed/i);
  });

  // Guards against ordering a cheap item from one restaurant and having it
  // fulfilled by another.
  it('400s for a menu item that belongs to a different restaurant', async () => {
    const req = mockRequest({
      user: CUSTOMER,
      body: orderBody({ items: [{ menuItemId: 'item-from-elsewhere', quantity: 1 }] }),
    });
    const { res, status, body } = mockResponse();

    await placeOrder(req, res);

    expect(status()).toBe(400);
    expect(body().error).toMatch(/not found on this restaurant/i);
  });

  it('409s for an unavailable item, naming it', async () => {
    const req = mockRequest({
      user: CUSTOMER,
      body: orderBody({ items: [{ menuItemId: 'item-3', quantity: 1 }] }),
    });
    const { res, status, body } = mockResponse();

    await placeOrder(req, res);

    expect(status()).toBe(409);
    expect(body().error).toContain('Sold Out Pasta');
  });

  it('409s below the minimum order amount', async () => {
    const req = mockRequest({
      user: CUSTOMER,
      body: orderBody({ items: [{ menuItemId: 'item-2', quantity: 1 }] }), // 120 < 100? no
    });
    vi.mocked(getRestaurant).mockResolvedValue({ ...RESTAURANT, minOrderAmount: 500 } as never);
    const { res, status, body } = mockResponse();

    await placeOrder(req, res);

    expect(status()).toBe(409);
    expect(body().error).toMatch(/Minimum order amount is 500/);
  });

  // The minimum is compared against the subtotal, so the delivery fee must not
  // help an order clear it.
  it('measures the minimum against the subtotal, not the total', async () => {
    vi.mocked(getRestaurant).mockResolvedValue({
      ...RESTAURANT,
      minOrderAmount: 130,
      deliveryFee: 40,
    } as never);
    const req = mockRequest({
      user: CUSTOMER,
      body: orderBody({ items: [{ menuItemId: 'item-2', quantity: 1 }] }), // subtotal 120
    });
    const { res, status } = mockResponse();

    await placeOrder(req, res);

    // 120 + 40 = 160 would clear 130; 120 alone does not.
    expect(status()).toBe(409);
  });

  it('accepts an order exactly at the minimum', async () => {
    arrangeSuccessfulInsert();
    vi.mocked(getRestaurant).mockResolvedValue({ ...RESTAURANT, minOrderAmount: 120 } as never);
    const req = mockRequest({
      user: CUSTOMER,
      body: orderBody({ items: [{ menuItemId: 'item-2', quantity: 1 }] }),
    });
    const { res, status } = mockResponse();

    await placeOrder(req, res);

    expect(status()).toBe(201);
  });
});

describe('placeOrder - request validation', () => {
  it.each([
    ['no items', { items: [] }],
    ['zero quantity', { items: [{ menuItemId: 'item-1', quantity: 0 }] }],
    ['negative quantity', { items: [{ menuItemId: 'item-1', quantity: -3 }] }],
    ['fractional quantity', { items: [{ menuItemId: 'item-1', quantity: 1.5 }] }],
    ['missing restaurantId', { restaurantId: undefined }],
    ['empty street', { deliveryAddress: { ...PUNE_ADDRESS, street: '' } }],
    ['missing city', { deliveryAddress: { street: '1 Main St', pincode: '411001' } }],
    ['missing pincode', { deliveryAddress: { street: '1 Main St', city: 'Pune' } }],
    ['unknown payment method', { paymentMethod: 'crypto' }],
  ])('400s on %s', async (_label, overrides) => {
    const req = mockRequest({ user: CUSTOMER, body: orderBody(overrides) });
    const { res, status } = mockResponse();

    await placeOrder(req, res);

    expect(status()).toBe(400);
    expect(getClient).not.toHaveBeenCalled();
  });

  it('defaults the payment method to cash on delivery', async () => {
    const { client } = arrangeSuccessfulInsert();
    const req = mockRequest({ user: CUSTOMER, body: orderBody() });
    const { res, status } = mockResponse();

    await placeOrder(req, res);

    expect(status()).toBe(201);
    const insert = client.query.mock.calls.find(([text]) =>
      String(text).includes('INSERT INTO orders')
    );
    expect(insert?.[1]).toContain('cod');
  });

  it('rejects notes longer than the column allows', async () => {
    const req = mockRequest({ user: CUSTOMER, body: orderBody({ notes: 'x'.repeat(501) }) });
    const { res, status } = mockResponse();

    await placeOrder(req, res);

    expect(status()).toBe(400);
  });
});

describe('placeOrder - transaction handling', () => {
  it('commits the order and its items together', async () => {
    const { calls } = arrangeSuccessfulInsert();
    const req = mockRequest({
      user: CUSTOMER,
      body: orderBody({
        items: [
          { menuItemId: 'item-1', quantity: 1 },
          { menuItemId: 'item-2', quantity: 1 },
        ],
      }),
    });
    const { res, status } = mockResponse();

    await placeOrder(req, res);

    expect(status()).toBe(201);
    expect(calls[0]).toBe('BEGIN');
    expect(calls.at(-1)).toBe('COMMIT');
    // One order insert plus one per line item, all inside the transaction.
    expect(calls.filter((c) => c === 'INSERT')).toHaveLength(3);
  });

  // A half-written order - a row with no items - would be worse than no order.
  it('rolls back and 500s when inserting an item fails', async () => {
    const { client, calls } = mockPgClient((text) => {
      if (text.includes('INSERT INTO orders')) return { rows: [{ id: 'order-abc' }] };
      if (text.includes('INSERT INTO order_items')) throw new Error('constraint violation');
      return { rows: [] };
    });
    vi.mocked(getClient).mockResolvedValue(client as never);

    const req = mockRequest({ user: CUSTOMER, body: orderBody() });
    const { res, status } = mockResponse();

    await placeOrder(req, res);

    expect(status()).toBe(500);
    expect(calls).toContain('ROLLBACK');
    expect(calls).not.toContain('COMMIT');
  });

  it('releases the connection even when the transaction fails', async () => {
    const { client } = mockPgClient((text) => {
      if (text.includes('INSERT INTO orders')) throw new Error('boom');
      return { rows: [] };
    });
    vi.mocked(getClient).mockResolvedValue(client as never);

    const req = mockRequest({ user: CUSTOMER, body: orderBody() });
    const { res } = mockResponse();

    await placeOrder(req, res);

    expect(client.release).toHaveBeenCalled();
  });

  it('releases the connection on success', async () => {
    const { client } = arrangeSuccessfulInsert();
    const req = mockRequest({ user: CUSTOMER, body: orderBody() });
    const { res } = mockResponse();

    await placeOrder(req, res);

    expect(client.release).toHaveBeenCalled();
  });
});

describe('placeOrder - payment method', () => {
  it.each([PaymentMethod.CARD, PaymentMethod.UPI, PaymentMethod.COD])(
    'records %s on the order and in order.placed',
    async (method) => {
      const { client } = arrangeSuccessfulInsert();
      const req = mockRequest({ user: CUSTOMER, body: orderBody({ paymentMethod: method }) });
      const { res, status, body } = mockResponse();

      await placeOrder(req, res);

      expect(status()).toBe(201);
      expect(body().data.paymentMethod).toBe(method);
      const insert = client.query.mock.calls.find(([text]) => String(text).includes('INSERT INTO orders'));
      expect(insert?.[1]).toContain(method);
      // payment-service decides between awaiting payment and cash from this.
      expect(publishEvent).toHaveBeenCalledWith(
        KAFKA_TOPICS.ORDER_PLACED,
        expect.objectContaining({ paymentMethod: method })
      );
    }
  );
});

describe('placeOrder - event publishing', () => {
  it('publishes order.placed with the server-computed total', async () => {
    arrangeSuccessfulInsert('order-xyz');
    const req = mockRequest({ user: CUSTOMER, body: orderBody() });
    const { res } = mockResponse();

    await placeOrder(req, res);

    expect(publishEvent).toHaveBeenCalledWith(
      KAFKA_TOPICS.ORDER_PLACED,
      expect.objectContaining({
        orderId: 'order-xyz',
        userId: CUSTOMER.userId,
        restaurantId: 'rest-1',
        totalAmount: 540,
      })
    );
  });

  // The order is already committed by this point. Losing a notification is a
  // far smaller problem than telling the customer their order failed.
  it('still returns 201 when Kafka is unreachable', async () => {
    arrangeSuccessfulInsert();
    vi.mocked(publishEvent).mockRejectedValue(new Error('broker unavailable'));
    const req = mockRequest({ user: CUSTOMER, body: orderBody() });
    const { res, status } = mockResponse();

    await placeOrder(req, res);

    expect(status()).toBe(201);
  });
});
