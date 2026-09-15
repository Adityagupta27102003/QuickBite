import { describe, it, expect, vi, beforeEach } from 'vitest';
import { OrderStatus, KAFKA_TOPICS } from '@quickbite/shared';
import { mockResponse, mockRequest, pgError, CUSTOMER, OTHER_CUSTOMER, OWNER } from './helpers';

vi.mock('../src/config/db', () => ({
  query: vi.fn(),
  getClient: vi.fn(),
  default: {},
}));
vi.mock('../src/config/kafka', () => ({
  publishEvent: vi.fn().mockResolvedValue(undefined),
}));

const { query } = await import('../src/config/db');
const { publishEvent } = await import('../src/config/kafka');
const { submitReview, getRestaurantReviews, getMyReviewedOrderIds } = await import(
  '../src/controllers/review.controller'
);

const ORDER_ID = '11111111-1111-4111-8111-111111111111';

const DELIVERED_ORDER = {
  user_id: CUSTOMER.userId,
  restaurant_id: 'rest-1',
  status: OrderStatus.DELIVERED,
};

const REVIEW_ROW = {
  id: 'review-1',
  order_id: ORDER_ID,
  user_id: CUSTOMER.userId,
  restaurant_id: 'rest-1',
  rating: 5,
  comment: 'Excellent and fast',
  created_at: '2026-09-15T00:00:00.000Z',
};

/**
 * Drives the sequence of queries submitReview makes:
 *   1. SELECT the order  2. SELECT an existing review  3. INSERT the review
 * Each is stubbed by matching on the SQL, so a change in call order does not
 * silently make a test pass against the wrong query.
 */
function arrangeQueries(options: {
  order?: unknown | null;
  existingReview?: unknown[];
  insert?: () => unknown[];
}) {
  vi.mocked(query).mockImplementation(async (text: string) => {
    if (text.includes('FROM orders')) {
      return options.order === null ? [] : [options.order ?? DELIVERED_ORDER];
    }
    if (text.includes('SELECT id FROM reviews')) {
      return (options.existingReview ?? []) as never;
    }
    if (text.includes('INSERT INTO reviews')) {
      return (options.insert ? options.insert() : [REVIEW_ROW]) as never;
    }
    return [] as never;
  });
}

beforeEach(() => vi.clearAllMocks());

describe('submitReview - who may review what', () => {
  it('accepts a review for the reviewer’s own delivered order', async () => {
    arrangeQueries({});
    const req = mockRequest({ user: CUSTOMER, body: { orderId: ORDER_ID, rating: 5, comment: 'Excellent and fast' } });
    const { res, status, body } = mockResponse();

    await submitReview(req, res);

    expect(status()).toBe(201);
    expect(body().data.rating).toBe(5);
  });

  it('404s for an order that does not exist', async () => {
    arrangeQueries({ order: null });
    const req = mockRequest({ user: CUSTOMER, body: { orderId: ORDER_ID, rating: 5 } });
    const { res, status } = mockResponse();

    await submitReview(req, res);

    expect(status()).toBe(404);
  });

  // Reviews carry weight in the restaurant's public rating, so only the person
  // who received the order may leave one.
  it('403s when the order belongs to someone else', async () => {
    arrangeQueries({});
    const req = mockRequest({ user: OTHER_CUSTOMER, body: { orderId: ORDER_ID, rating: 1 } });
    const { res, status, body } = mockResponse();

    await submitReview(req, res);

    expect(status()).toBe(403);
    expect(body().error).toMatch(/your own orders/i);
  });

  it('403s when a restaurant owner tries to review an order', async () => {
    arrangeQueries({});
    const req = mockRequest({ user: OWNER, body: { orderId: ORDER_ID, rating: 5 } });
    const { res, status } = mockResponse();

    await submitReview(req, res);

    expect(status()).toBe(403);
  });

  // Rating food that never arrived is the thing this check exists to stop.
  it.each([
    OrderStatus.PENDING,
    OrderStatus.CONFIRMED,
    OrderStatus.PREPARING,
    OrderStatus.READY,
    OrderStatus.PICKED_UP,
    OrderStatus.CANCELLED,
  ])('409s for an order in %s', async (status) => {
    arrangeQueries({ order: { ...DELIVERED_ORDER, status } });
    const req = mockRequest({ user: CUSTOMER, body: { orderId: ORDER_ID, rating: 5 } });
    const { res, status: got, body } = mockResponse();

    await submitReview(req, res);

    expect(got()).toBe(409);
    expect(body().error).toMatch(/delivered/i);
  });
});

describe('submitReview - one review per order', () => {
  it('409s when a review already exists', async () => {
    arrangeQueries({ existingReview: [{ id: 'review-1' }] });
    const req = mockRequest({ user: CUSTOMER, body: { orderId: ORDER_ID, rating: 1 } });
    const { res, status, body } = mockResponse();

    await submitReview(req, res);

    expect(status()).toBe(409);
    expect(body().error).toMatch(/already reviewed/i);
  });

  // Two concurrent submissions both pass the existence check, then one loses
  // the UNIQUE constraint. That loser must read as a duplicate, not a 500.
  it('turns a unique-violation race into the same 409', async () => {
    arrangeQueries({
      existingReview: [],
      insert: () => {
        throw pgError('23505', 'duplicate key value violates unique constraint');
      },
    });
    const req = mockRequest({ user: CUSTOMER, body: { orderId: ORDER_ID, rating: 4 } });
    const { res, status, body } = mockResponse();

    await submitReview(req, res);

    expect(status()).toBe(409);
    expect(body().error).toMatch(/already reviewed/i);
  });

  // Only 23505 means "duplicate"; every other database failure is a real fault
  // and must not be disguised as a client error.
  it('lets an unrelated database error surface as a 500', async () => {
    arrangeQueries({
      existingReview: [],
      insert: () => {
        throw pgError('08006', 'connection failure');
      },
    });
    const req = mockRequest({ user: CUSTOMER, body: { orderId: ORDER_ID, rating: 4 } });
    const { res, status } = mockResponse();

    await submitReview(req, res);

    expect(status()).toBe(500);
  });
});

describe('submitReview - input validation', () => {
  it.each([
    ['rating 0', 0],
    ['rating 6', 6],
    ['rating -1', -1],
    ['rating 2.5', 2.5],
    ['rating 9', 9],
  ])('400s on %s', async (_label, rating) => {
    arrangeQueries({});
    const req = mockRequest({ user: CUSTOMER, body: { orderId: ORDER_ID, rating } });
    const { res, status } = mockResponse();

    await submitReview(req, res);

    expect(status()).toBe(400);
  });

  it.each([1, 2, 3, 4, 5])('accepts rating %i', async (rating) => {
    arrangeQueries({ insert: () => [{ ...REVIEW_ROW, rating }] });
    const req = mockRequest({ user: CUSTOMER, body: { orderId: ORDER_ID, rating } });
    const { res, status } = mockResponse();

    await submitReview(req, res);

    expect(status()).toBe(201);
  });

  it('400s on an orderId that is not a uuid', async () => {
    const req = mockRequest({ user: CUSTOMER, body: { orderId: 'not-a-uuid', rating: 5 } });
    const { res, status } = mockResponse();

    await submitReview(req, res);

    expect(status()).toBe(400);
  });

  it('400s on a comment past the length limit', async () => {
    arrangeQueries({});
    const req = mockRequest({
      user: CUSTOMER,
      body: { orderId: ORDER_ID, rating: 5, comment: 'x'.repeat(1001) },
    });
    const { res, status } = mockResponse();

    await submitReview(req, res);

    expect(status()).toBe(400);
  });

  it('accepts a review with no comment', async () => {
    arrangeQueries({ insert: () => [{ ...REVIEW_ROW, comment: null }] });
    const req = mockRequest({ user: CUSTOMER, body: { orderId: ORDER_ID, rating: 5 } });
    const { res, status } = mockResponse();

    await submitReview(req, res);

    expect(status()).toBe(201);
  });
});

describe('submitReview - rating aggregation event', () => {
  it('publishes review.submitted so restaurant-service can fold in the score', async () => {
    arrangeQueries({});
    const req = mockRequest({ user: CUSTOMER, body: { orderId: ORDER_ID, rating: 5 } });
    const { res } = mockResponse();

    await submitReview(req, res);

    expect(publishEvent).toHaveBeenCalledWith(
      KAFKA_TOPICS.REVIEW_SUBMITTED,
      expect.objectContaining({
        reviewId: 'review-1',
        orderId: ORDER_ID,
        restaurantId: 'rest-1',
        rating: 5,
      })
    );
  });

  // The restaurant id comes from the order row, not the request, so a client
  // cannot aim its rating at a different restaurant.
  it('takes the restaurant id from the order, not the request body', async () => {
    arrangeQueries({ order: { ...DELIVERED_ORDER, restaurant_id: 'real-restaurant' } });
    const req = mockRequest({
      user: CUSTOMER,
      body: { orderId: ORDER_ID, rating: 1, restaurantId: 'a-competitor' },
    });
    const { res } = mockResponse();

    await submitReview(req, res);

    const insert = vi.mocked(query).mock.calls.find(([text]) =>
      String(text).includes('INSERT INTO reviews')
    );
    expect(insert?.[1]).toContain('real-restaurant');
    expect(insert?.[1]).not.toContain('a-competitor');
  });

  it('does not fail the review when publishing fails', async () => {
    arrangeQueries({});
    vi.mocked(publishEvent).mockRejectedValue(new Error('broker down'));
    const req = mockRequest({ user: CUSTOMER, body: { orderId: ORDER_ID, rating: 5 } });
    const { res, status } = mockResponse();

    await submitReview(req, res);

    expect(status()).toBe(201);
  });
});

describe('getRestaurantReviews', () => {
  function arrangeList(rows: unknown[], count: string, avg: string | null) {
    vi.mocked(query).mockImplementation(async (text: string) => {
      if (text.includes('SELECT id, rating')) return rows as never;
      if (text.includes('COUNT(*)')) return [{ count }] as never;
      if (text.includes('AVG(rating)')) return [{ avg }] as never;
      return [] as never;
    });
  }

  it('returns reviews with a total and average', async () => {
    arrangeList([REVIEW_ROW], '2', '3.50');
    const req = mockRequest({ params: { restaurantId: 'rest-1' } });
    const { res, status, body } = mockResponse();

    await getRestaurantReviews(req, res);

    expect(status()).toBe(200);
    expect(body().data.total).toBe(2);
    expect(body().data.averageRating).toBe(3.5);
  });

  // A restaurant with no reviews must read as 0, not NaN or null, or the
  // frontend's toFixed(1) call blows up.
  it('reports an average of 0 when there are no reviews', async () => {
    arrangeList([], '0', null);
    const req = mockRequest({ params: { restaurantId: 'rest-1' } });
    const { res, body } = mockResponse();

    await getRestaurantReviews(req, res);

    expect(body().data.averageRating).toBe(0);
    expect(body().data.total).toBe(0);
    expect(body().data.totalPages).toBe(0);
  });

  it('computes totalPages from the limit', async () => {
    arrangeList([REVIEW_ROW], '11', '4.00');
    const req = mockRequest({ params: { restaurantId: 'rest-1' }, query: { limit: '5' } });
    const { res, body } = mockResponse();

    await getRestaurantReviews(req, res);

    expect(body().data.totalPages).toBe(3);
  });

  it('offsets by page', async () => {
    arrangeList([REVIEW_ROW], '30', '4.00');
    const req = mockRequest({ params: { restaurantId: 'rest-1' }, query: { page: '3', limit: '5' } });
    const { res } = mockResponse();

    await getRestaurantReviews(req, res);

    const select = vi.mocked(query).mock.calls.find(([text]) =>
      String(text).includes('SELECT id, rating')
    );
    // LIMIT 5 OFFSET 10 for page 3.
    expect(select?.[1]).toEqual(['rest-1', 5, 10]);
  });

  it.each([
    ['page 0', { page: '0' }],
    ['a negative page', { page: '-1' }],
    ['a limit above the cap', { limit: '500' }],
    ['a non-numeric page', { page: 'abc' }],
  ])('400s on %s', async (_label, q) => {
    const req = mockRequest({ params: { restaurantId: 'rest-1' }, query: q });
    const { res, status } = mockResponse();

    await getRestaurantReviews(req, res);

    expect(status()).toBe(400);
  });
});

describe('getMyReviewedOrderIds', () => {
  it('returns a flat list of order ids for the signed-in customer', async () => {
    vi.mocked(query).mockResolvedValue([{ order_id: 'a' }, { order_id: 'b' }] as never);
    const req = mockRequest({ user: CUSTOMER });
    const { res, body } = mockResponse();

    await getMyReviewedOrderIds(req, res);

    expect(body().data).toEqual(['a', 'b']);
  });

  it('scopes the query to the caller', async () => {
    vi.mocked(query).mockResolvedValue([] as never);
    const req = mockRequest({ user: CUSTOMER });
    const { res } = mockResponse();

    await getMyReviewedOrderIds(req, res);

    expect(vi.mocked(query).mock.calls[0][1]).toEqual([CUSTOMER.userId]);
  });

  it('returns an empty list rather than failing when nothing is reviewed', async () => {
    vi.mocked(query).mockResolvedValue([] as never);
    const req = mockRequest({ user: CUSTOMER });
    const { res, status, body } = mockResponse();

    await getMyReviewedOrderIds(req, res);

    expect(status()).toBe(200);
    expect(body().data).toEqual([]);
  });
});
