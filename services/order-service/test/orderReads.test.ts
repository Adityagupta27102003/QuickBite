import { describe, it, expect, vi, beforeEach } from 'vitest';
import { OrderStatus } from '@quickbite/shared';
import { mockResponse, mockRequest, CUSTOMER, OTHER_CUSTOMER, OWNER, DRIVER } from './helpers';

vi.mock('../src/config/db', () => ({ query: vi.fn(), getClient: vi.fn(), default: {} }));
vi.mock('../src/config/kafka', () => ({ publishEvent: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../src/utils/restaurantClient', () => ({
  getRestaurant: vi.fn(),
  getMenuItems: vi.fn(),
}));

const { query } = await import('../src/config/db');
const { getRestaurant } = await import('../src/utils/restaurantClient');
const { getOrder, getMyOrders, getAvailableOrders } = await import(
  '../src/controllers/order.controller'
);

function order(overrides: Record<string, unknown> = {}) {
  return {
    id: 'order-1',
    user_id: CUSTOMER.userId,
    restaurant_id: 'rest-1',
    status: OrderStatus.READY,
    driver_id: null,
    items: [],
    ...overrides,
  };
}

/** Stubs the order SELECT and the COUNT the paginated readers issue. */
function arrange(rows: unknown[], count = String(rows.length)) {
  vi.mocked(query).mockImplementation(async (text: string) => {
    if (text.includes('COUNT(*)')) return [{ count }] as never;
    return rows as never;
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getRestaurant).mockResolvedValue({ _id: 'rest-1', ownerId: OWNER.userId } as never);
});

describe('getOrder - who can read an order', () => {
  it('lets the customer who placed it read it', async () => {
    arrange([order()]);
    const req = mockRequest({ user: CUSTOMER, params: { id: 'order-1' } });
    const { res, status, body } = mockResponse();

    await getOrder(req, res);

    expect(status()).toBe(200);
    expect(body().data.id).toBe('order-1');
  });

  it('404s for an order that does not exist', async () => {
    arrange([]);
    const req = mockRequest({ user: CUSTOMER, params: { id: 'nope' } });
    const { res, status } = mockResponse();

    await getOrder(req, res);

    expect(status()).toBe(404);
  });

  // Order ids are guessable enough that this is the only thing stopping one
  // customer from reading another's delivery address.
  it('403s for a different customer', async () => {
    arrange([order()]);
    const req = mockRequest({ user: OTHER_CUSTOMER, params: { id: 'order-1' } });
    const { res, status } = mockResponse();

    await getOrder(req, res);

    expect(status()).toBe(403);
  });

  it('lets the owner of the restaurant read it', async () => {
    arrange([order()]);
    const req = mockRequest({ user: OWNER, params: { id: 'order-1' } });
    const { res, status } = mockResponse();

    await getOrder(req, res);

    expect(status()).toBe(200);
  });

  it('403s for an owner of a different restaurant', async () => {
    arrange([order()]);
    vi.mocked(getRestaurant).mockResolvedValue({ _id: 'rest-1', ownerId: 'other-owner' } as never);
    const req = mockRequest({ user: OWNER, params: { id: 'order-1' } });
    const { res, status } = mockResponse();

    await getOrder(req, res);

    expect(status()).toBe(403);
  });

  it('403s for an owner when the restaurant cannot be resolved', async () => {
    arrange([order()]);
    vi.mocked(getRestaurant).mockResolvedValue(null);
    const req = mockRequest({ user: OWNER, params: { id: 'order-1' } });
    const { res, status } = mockResponse();

    await getOrder(req, res);

    expect(status()).toBe(403);
  });

  // An unclaimed order has to be visible to any driver deciding whether to
  // take it, which is why driver access is broader before a claim than after.
  it('lets any driver read an unclaimed order', async () => {
    arrange([order({ status: OrderStatus.READY, driver_id: null })]);
    const req = mockRequest({ user: DRIVER, params: { id: 'order-1' } });
    const { res, status } = mockResponse();

    await getOrder(req, res);

    expect(status()).toBe(200);
  });

  it('lets the assigned driver read their claimed order', async () => {
    arrange([order({ status: OrderStatus.PICKED_UP, driver_id: DRIVER.userId })]);
    const req = mockRequest({ user: DRIVER, params: { id: 'order-1' } });
    const { res, status } = mockResponse();

    await getOrder(req, res);

    expect(status()).toBe(200);
  });

  it('403s for a driver once someone else has claimed it', async () => {
    arrange([order({ status: OrderStatus.PICKED_UP, driver_id: 'another-driver' })]);
    const req = mockRequest({ user: DRIVER, params: { id: 'order-1' } });
    const { res, status } = mockResponse();

    await getOrder(req, res);

    expect(status()).toBe(403);
  });

  it('500s when the query fails', async () => {
    vi.mocked(query).mockRejectedValue(new Error('db down'));
    const req = mockRequest({ user: CUSTOMER, params: { id: 'order-1' } });
    const { res, status } = mockResponse();

    await getOrder(req, res);

    expect(status()).toBe(500);
  });
});

describe('getMyOrders', () => {
  it('returns the caller’s orders with pagination metadata', async () => {
    arrange([order()], '13');
    const req = mockRequest({ user: CUSTOMER, query: { page: '1', limit: '10' } });
    const { res, status, body } = mockResponse();

    await getMyOrders(req, res);

    expect(status()).toBe(200);
    expect(body().data.total).toBe(13);
    expect(body().data.totalPages).toBe(2);
  });

  it('scopes every query to the signed-in customer', async () => {
    arrange([], '0');
    const req = mockRequest({ user: CUSTOMER });
    const { res } = mockResponse();

    await getMyOrders(req, res);

    for (const [, params] of vi.mocked(query).mock.calls) {
      expect(params?.[0]).toBe(CUSTOMER.userId);
    }
  });

  it('offsets correctly for a later page', async () => {
    arrange([], '50');
    const req = mockRequest({ user: CUSTOMER, query: { page: '3', limit: '10' } });
    const { res } = mockResponse();

    await getMyOrders(req, res);

    const select = vi.mocked(query).mock.calls.find(([t]) => !String(t).includes('COUNT(*)'));
    expect(select?.[1]).toEqual([CUSTOMER.userId, 10, 20]);
  });

  it('defaults to the first page of 20', async () => {
    arrange([], '0');
    const req = mockRequest({ user: CUSTOMER });
    const { res } = mockResponse();

    await getMyOrders(req, res);

    const select = vi.mocked(query).mock.calls.find(([t]) => !String(t).includes('COUNT(*)'));
    expect(select?.[1]).toEqual([CUSTOMER.userId, 20, 0]);
  });

  it.each([
    ['page 0', { page: '0' }],
    ['a limit over the cap', { limit: '1000' }],
    ['a non-numeric limit', { limit: 'lots' }],
  ])('400s on %s', async (_label, q) => {
    const req = mockRequest({ user: CUSTOMER, query: q });
    const { res, status } = mockResponse();

    await getMyOrders(req, res);

    expect(status()).toBe(400);
  });

  it('500s when the query fails', async () => {
    vi.mocked(query).mockRejectedValue(new Error('db down'));
    const req = mockRequest({ user: CUSTOMER });
    const { res, status } = mockResponse();

    await getMyOrders(req, res);

    expect(status()).toBe(500);
  });
});

describe('getAvailableOrders', () => {
  it('returns unclaimed orders plus the driver’s own in-progress ones', async () => {
    arrange([order()], '4');
    const req = mockRequest({ user: DRIVER });
    const { res, status, body } = mockResponse();

    await getAvailableOrders(req, res);

    expect(status()).toBe(200);
    expect(body().data.total).toBe(4);

    const select = vi.mocked(query).mock.calls.find(([t]) => !String(t).includes('COUNT(*)'));
    // ready (anyone's) OR picked_up AND mine - so one driver never sees
    // another driver's active delivery.
    expect(select?.[1]).toEqual([
      OrderStatus.READY,
      OrderStatus.PICKED_UP,
      DRIVER.userId,
      20,
      0,
    ]);
  });

  // Oldest first, so an order does not sit unclaimed while newer ones are taken.
  it('orders the queue oldest first', async () => {
    arrange([], '0');
    const req = mockRequest({ user: DRIVER });
    const { res } = mockResponse();

    await getAvailableOrders(req, res);

    const select = vi.mocked(query).mock.calls.find(([t]) => !String(t).includes('COUNT(*)'));
    expect(String(select?.[0])).toContain('ORDER BY o.created_at ASC');
  });

  it('paginates', async () => {
    arrange([], '30');
    const req = mockRequest({ user: DRIVER, query: { page: '2', limit: '5' } });
    const { res, body } = mockResponse();

    await getAvailableOrders(req, res);

    expect(body().data.totalPages).toBe(6);
    const select = vi.mocked(query).mock.calls.find(([t]) => !String(t).includes('COUNT(*)'));
    expect(select?.[1]?.slice(-2)).toEqual([5, 5]);
  });

  it('400s on an invalid page', async () => {
    const req = mockRequest({ user: DRIVER, query: { page: '-2' } });
    const { res, status } = mockResponse();

    await getAvailableOrders(req, res);

    expect(status()).toBe(400);
  });

  it('500s when the query fails', async () => {
    vi.mocked(query).mockRejectedValue(new Error('db down'));
    const req = mockRequest({ user: DRIVER });
    const { res, status } = mockResponse();

    await getAvailableOrders(req, res);

    expect(status()).toBe(500);
  });
});
