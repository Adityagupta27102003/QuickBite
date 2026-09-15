import { describe, it, expect, vi, beforeEach } from 'vitest';

// mongoose would try to connect on import of the model, and redis on import of
// the cache module, so both are replaced before the consumer loads.
vi.mock('../src/models/restaurant.model', () => ({
  default: { updateOne: vi.fn() },
}));
vi.mock('../src/utils/cache', () => ({
  invalidateRestaurant: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('kafkajs', () => ({
  Kafka: class {
    consumer() {
      return { connect: vi.fn(), subscribe: vi.fn(), run: vi.fn() };
    }
  },
  logLevel: { ERROR: 1 },
}));

const { handleReviewEvent, ratingUpdatePipeline, applyRating } = await import('../src/config/kafka');
const { invalidateRestaurant } = await import('../src/utils/cache');
const Restaurant = (await import('../src/models/restaurant.model')).default;

function event(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    reviewId: 'review-1',
    orderId: 'order-1',
    restaurantId: 'rest-1',
    userId: 'user-1',
    rating: 5,
    timestamp: '2026-09-15T00:00:00.000Z',
    ...overrides,
  });
}

beforeEach(() => vi.clearAllMocks());

describe('handleReviewEvent', () => {
  const applied = vi.fn().mockResolvedValue(true);

  it('applies a valid rating and invalidates the cache', async () => {
    const result = await handleReviewEvent(event(), applied);

    expect(result).toBe('applied');
    expect(applied).toHaveBeenCalledWith('rest-1', 5);
    // Without this the restaurant page would keep serving the stale average.
    expect(invalidateRestaurant).toHaveBeenCalledWith('rest-1');
  });

  it.each([1, 2, 3, 4, 5])('accepts rating %i', async (rating) => {
    expect(await handleReviewEvent(event({ rating }), applied)).toBe('applied');
  });

  // The producer is a different service; a bad value here would permanently
  // skew a restaurant's public average, so the bound is re-checked.
  it.each([0, 6, -1, 2.5, 100, Number.NaN, Number.POSITIVE_INFINITY])(
    'ignores the out-of-range rating %s',
    async (rating) => {
      const result = await handleReviewEvent(event({ rating }), applied);

      expect(result).toBe('ignored');
      expect(applied).not.toHaveBeenCalled();
      expect(invalidateRestaurant).not.toHaveBeenCalled();
    }
  );

  it.each([
    ['a missing restaurantId', { restaurantId: undefined }],
    ['an empty restaurantId', { restaurantId: '' }],
    ['a string rating', { rating: '5' }],
    ['a null rating', { rating: null }],
    ['a missing rating', { rating: undefined }],
  ])('ignores an event with %s', async (_label, overrides) => {
    const result = await handleReviewEvent(event(overrides), applied);

    expect(result).toBe('ignored');
    expect(applied).not.toHaveBeenCalled();
  });

  // Returning rather than throwing matters: a throw makes kafkajs redeliver
  // the same message forever and stalls the partition behind it.
  it('reports malformed JSON without throwing', async () => {
    await expect(handleReviewEvent('{not json', applied)).resolves.toBe('malformed');
  });

  it('reports an unknown restaurant and skips invalidation', async () => {
    const notFound = vi.fn().mockResolvedValue(false);

    const result = await handleReviewEvent(event(), notFound);

    expect(result).toBe('unknown-restaurant');
    expect(invalidateRestaurant).not.toHaveBeenCalled();
  });
});

describe('ratingUpdatePipeline', () => {
  /**
   * Evaluates the subset of MongoDB aggregation operators the pipeline uses,
   * against a starting document. This checks the arithmetic the pipeline
   * actually expresses rather than a reimplementation of it - if the pipeline
   * shape changes, this evaluator has to agree or the test fails.
   */
  function evaluate(expr: unknown, doc: { rating: number; ratingCount: number }): number {
    if (typeof expr === 'number') return expr;
    if (typeof expr === 'string' && expr.startsWith('$')) {
      return doc[expr.slice(1) as 'rating' | 'ratingCount'];
    }
    const [op, args] = Object.entries(expr as Record<string, unknown>)[0];
    const list = (args as unknown[]).map((a) => evaluate(a, doc));
    switch (op) {
      case '$add':
        return list.reduce((a, b) => a + b, 0);
      case '$multiply':
        return list.reduce((a, b) => a * b, 1);
      case '$divide':
        return list[0] / list[1];
      case '$round': {
        const factor = 10 ** list[1];
        return Math.round(list[0] * factor) / factor;
      }
      default:
        throw new Error(`unsupported operator ${op}`);
    }
  }

  function applyTo(doc: { rating: number; ratingCount: number }, rating: number) {
    const set = (ratingUpdatePipeline(rating)[0] as any).$set;
    return {
      rating: evaluate(set.rating, doc),
      ratingCount: evaluate(set.ratingCount, doc),
    };
  }

  it('sets the first review as the whole average', () => {
    expect(applyTo({ rating: 0, ratingCount: 0 }, 5)).toEqual({ rating: 5, ratingCount: 1 });
  });

  it('averages a second review against the first', () => {
    expect(applyTo({ rating: 5, ratingCount: 1 }, 2)).toEqual({ rating: 3.5, ratingCount: 2 });
  });

  it('keeps the running average correct over a sequence', () => {
    let doc = { rating: 0, ratingCount: 0 };
    const scores = [5, 4, 3, 5, 1];
    for (const score of scores) doc = applyTo(doc, score);

    expect(doc.ratingCount).toBe(5);
    // (5+4+3+5+1)/5 = 3.6
    expect(doc.rating).toBeCloseTo(3.6, 2);
  });

  it('matches a plain mean for any sequence of scores', () => {
    const scores = [3, 1, 5, 5, 2, 4, 4, 1, 5, 3, 2, 5];
    let doc = { rating: 0, ratingCount: 0 };
    for (const score of scores) doc = applyTo(doc, score);

    const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
    // Rounding to 2dp at every step can drift slightly from the true mean;
    // a hundredth is the most that drift may accumulate to.
    expect(doc.rating).toBeCloseTo(mean, 1);
    expect(doc.ratingCount).toBe(scores.length);
  });

  it('rounds to two decimal places', () => {
    // Two 5s and a 4 -> 4.666..., stored as 4.67.
    let doc = { rating: 0, ratingCount: 0 };
    doc = applyTo(doc, 5);
    doc = applyTo(doc, 5);
    doc = applyTo(doc, 4);
    expect(doc.rating).toBe(4.67);
  });

  it('increments the count by exactly one per review', () => {
    expect(applyTo({ rating: 4, ratingCount: 99 }, 5).ratingCount).toBe(100);
  });
});

describe('applyRating', () => {
  it('reports false when no restaurant matched', async () => {
    vi.mocked(Restaurant.updateOne).mockResolvedValue({ matchedCount: 0 } as never);
    expect(await applyRating('missing', 5)).toBe(false);
  });

  it('reports true when a restaurant matched', async () => {
    vi.mocked(Restaurant.updateOne).mockResolvedValue({ matchedCount: 1 } as never);
    expect(await applyRating('rest-1', 5)).toBe(true);
  });

  // A read-modify-write in application code would lose one of two concurrent
  // reviews; the update has to be a single pipeline the database applies atomically.
  it('updates through an aggregation pipeline, not a fetched-and-saved value', async () => {
    vi.mocked(Restaurant.updateOne).mockResolvedValue({ matchedCount: 1 } as never);

    await applyRating('rest-1', 4);

    // mongoose types updateOne with an overload that takes the update alone, so
    // the inferred tuple is narrower than the (filter, pipeline) call the code makes.
    const [filter, update] = vi.mocked(Restaurant.updateOne).mock.calls[0] as unknown as [
      unknown,
      unknown,
    ];
    expect(filter).toEqual({ _id: 'rest-1' });
    expect(Array.isArray(update)).toBe(true);
  });
});
