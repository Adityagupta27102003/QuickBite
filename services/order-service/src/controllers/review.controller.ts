import { Request, Response } from 'express';
import { z } from 'zod';
import { query } from '../config/db';
import { publishEvent } from '../config/kafka';
import { successResponse, errorResponse, OrderStatus, KAFKA_TOPICS } from '@quickbite/shared';
import { AuthRequest } from '../middleware/auth.middleware';

// Reviews live here rather than in restaurant-service because only
// order-service can verify the reviewer actually received the order. The
// resulting rating is pushed to restaurant-service over Kafka, which keeps the
// dependency one-directional (order -> restaurant) like the rest of the system.

const SubmitReviewSchema = z.object({
  orderId: z.string().uuid(),
  rating: z.number().int().min(1).max(5),
  comment: z.string().max(1000).optional(),
});

const ListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(50).optional().default(20),
});

interface ReviewRow {
  id: string;
  order_id: string;
  user_id: string;
  restaurant_id: string;
  rating: number;
  comment: string | null;
  created_at: string;
}

export async function submitReview(req: AuthRequest, res: Response) {
  try {
    const parsed = SubmitReviewSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json(errorResponse(parsed.error.errors[0].message));
    }
    const { orderId, rating, comment } = parsed.data;

    const orders = await query<{ user_id: string; restaurant_id: string; status: string }>(
      'SELECT user_id, restaurant_id, status FROM orders WHERE id = $1',
      [orderId]
    );
    if (orders.length === 0) return res.status(404).json(errorResponse('Order not found'));
    const order = orders[0];

    if (order.user_id !== req.user!.userId) {
      return res.status(403).json(errorResponse('You can only review your own orders'));
    }
    if (order.status !== OrderStatus.DELIVERED) {
      return res.status(409).json(errorResponse('You can only review delivered orders'));
    }

    // The UNIQUE constraint on order_id is the real guard against duplicates;
    // this check just turns the race-free failure into a friendly message.
    const existing = await query<{ id: string }>('SELECT id FROM reviews WHERE order_id = $1', [orderId]);
    if (existing.length > 0) {
      return res.status(409).json(errorResponse('You have already reviewed this order'));
    }

    let review: ReviewRow;
    try {
      const inserted = await query<ReviewRow>(
        `INSERT INTO reviews (order_id, user_id, restaurant_id, rating, comment)
         VALUES ($1,$2,$3,$4,$5) RETURNING *`,
        [orderId, req.user!.userId, order.restaurant_id, rating, comment ?? null]
      );
      review = inserted[0];
    } catch (err) {
      // 23505 = unique_violation: another request reviewed this order first.
      if ((err as { code?: string }).code === '23505') {
        return res.status(409).json(errorResponse('You have already reviewed this order'));
      }
      throw err;
    }

    publishEvent(KAFKA_TOPICS.REVIEW_SUBMITTED, {
      reviewId: review.id,
      orderId,
      restaurantId: order.restaurant_id,
      userId: req.user!.userId,
      rating,
      timestamp: new Date().toISOString(),
    }).catch((err) => console.error('Kafka publish error:', err));

    return res.status(201).json(successResponse(review, 'Thanks for your review'));
  } catch (err) {
    console.error('submitReview error:', err);
    return res.status(500).json(errorResponse('Internal server error'));
  }
}

/** Public: reviews for a restaurant, newest first. */
export async function getRestaurantReviews(req: Request, res: Response) {
  try {
    const { restaurantId } = req.params;
    const parsed = ListQuerySchema.safeParse(req.query);
    if (!parsed.success) return res.status(400).json(errorResponse(parsed.error.errors[0].message));
    const { page, limit } = parsed.data;
    const offset = (page - 1) * limit;

    const [reviews, countRows, avgRows] = await Promise.all([
      query<ReviewRow>(
        `SELECT id, rating, comment, created_at FROM reviews
         WHERE restaurant_id = $1 ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
        [restaurantId, limit, offset]
      ),
      query<{ count: string }>('SELECT COUNT(*) FROM reviews WHERE restaurant_id = $1', [restaurantId]),
      query<{ avg: string | null }>('SELECT AVG(rating)::numeric(3,2) AS avg FROM reviews WHERE restaurant_id = $1', [
        restaurantId,
      ]),
    ]);
    const total = Number(countRows[0].count);

    return res.json(
      successResponse({
        data: reviews,
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
        averageRating: avgRows[0].avg ? Number(avgRows[0].avg) : 0,
      })
    );
  } catch (err) {
    console.error('getRestaurantReviews error:', err);
    return res.status(500).json(errorResponse('Internal server error'));
  }
}

/** Lets the UI know which of the customer's orders still need a review. */
export async function getMyReviewedOrderIds(req: AuthRequest, res: Response) {
  try {
    const rows = await query<{ order_id: string }>('SELECT order_id FROM reviews WHERE user_id = $1', [
      req.user!.userId,
    ]);
    return res.json(successResponse(rows.map((r) => r.order_id)));
  } catch (err) {
    console.error('getMyReviewedOrderIds error:', err);
    return res.status(500).json(errorResponse('Internal server error'));
  }
}
