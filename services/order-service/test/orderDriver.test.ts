import { describe, it, expect, vi, beforeEach } from 'vitest';
import { OrderStatus } from '@quickbite/shared';
import { mockResponse, mockRequest, CUSTOMER, OTHER_CUSTOMER, OWNER, DRIVER } from './helpers';

vi.mock('../src/config/db', () => ({ query: vi.fn(), getClient: vi.fn(), default: {} }));
vi.mock('../src/config/kafka', () => ({ publishEvent: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../src/utils/restaurantClient', () => ({ getRestaurant: vi.fn(), getMenuItems: vi.fn() }));
vi.mock('../src/utils/userClient', () => ({ getUserContact: vi.fn() }));

const { query } = await import('../src/config/db');
const { getUserContact } = await import('../src/utils/userClient');
const { getOrderDriver } = await import('../src/controllers/order.controller');

const RAVI = { name: 'Ravi', phone: '+91 98765 43210' };

function arrange(overrides: Record<string, unknown> = {}) {
  vi.mocked(query).mockResolvedValue([
    { user_id: CUSTOMER.userId, status: OrderStatus.PICKED_UP, driver_id: DRIVER.userId, ...overrides },
  ] as never);
}

async function ask(user = CUSTOMER) {
  const { res, status, body } = mockResponse();
  await getOrderDriver(mockRequest({ user, params: { id: 'order-1' } }), res);
  return { status: status(), body: body() };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getUserContact).mockResolvedValue(RAVI);
});

describe('getOrderDriver - who is bringing my food', () => {
  it('gives the customer the name and phone of the driver carrying their order', async () => {
    arrange();

    const { status, body } = await ask();

    expect(status).toBe(200);
    expect(body.data).toEqual(RAVI);
    expect(getUserContact).toHaveBeenCalledWith(DRIVER.userId);
  });

  it('404s for an order that does not exist', async () => {
    vi.mocked(query).mockResolvedValue([] as never);
    expect((await ask()).status).toBe(404);
  });

  // A driver's phone number is personal data; only the person waiting for the
  // food gets it.
  it.each([
    ['another customer', OTHER_CUSTOMER],
    ['the restaurant', OWNER],
    ['the driver themself', DRIVER],
  ])('403s for %s, without looking the driver up', async (_label, user) => {
    arrange();

    expect((await ask(user)).status).toBe(403);
    expect(getUserContact).not.toHaveBeenCalled();
  });

  it.each([OrderStatus.CONFIRMED, OrderStatus.READY, OrderStatus.DELIVERED, OrderStatus.CANCELLED])(
    'shares nothing while the order is %s',
    async (status) => {
      arrange({ status, driver_id: status === OrderStatus.DELIVERED ? DRIVER.userId : null });

      expect((await ask()).status).toBe(409);
      expect(getUserContact).not.toHaveBeenCalled();
    }
  );

  it('502s when user-service cannot say who the driver is', async () => {
    arrange();
    vi.mocked(getUserContact).mockResolvedValue(null);

    expect((await ask()).status).toBe(502);
  });

  it('500s, rather than throwing, when user-service is unreachable', async () => {
    arrange();
    vi.mocked(getUserContact).mockRejectedValue(new TypeError('fetch failed'));

    expect((await ask()).status).toBe(500);
  });
});
