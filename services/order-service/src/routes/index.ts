import { Router } from 'express';
import { UserRole } from '@quickbite/shared';
import {
  placeOrder,
  getMyOrders,
  getRestaurantOrders,
  getAvailableOrders,
  getOrder,
  getOrderDriver,
  updateOrderStatus,
} from '../controllers/order.controller';
import {
  submitReview,
  getRestaurantReviews,
  getMyReviewedOrderIds,
} from '../controllers/review.controller';
import { authenticate, requireRole } from '../middleware/auth.middleware';

const router = Router();

// ─── Orders ───────────────────────────────────────────────────────
router.post('/orders', authenticate, requireRole(UserRole.CUSTOMER), placeOrder);
router.get('/orders/my', authenticate, requireRole(UserRole.CUSTOMER), getMyOrders);
router.get('/orders/available', authenticate, requireRole(UserRole.DRIVER), getAvailableOrders);
router.get('/orders/restaurant/:restaurantId', authenticate, requireRole(UserRole.RESTAURANT_OWNER), getRestaurantOrders);
router.get('/orders/:id', authenticate, getOrder);
router.get('/orders/:id/driver', authenticate, requireRole(UserRole.CUSTOMER), getOrderDriver);
router.patch('/orders/:id/status', authenticate, updateOrderStatus);

// ─── Reviews ──────────────────────────────────────────────────────
router.post('/reviews', authenticate, requireRole(UserRole.CUSTOMER), submitReview);
router.get('/reviews/mine', authenticate, requireRole(UserRole.CUSTOMER), getMyReviewedOrderIds);
router.get('/reviews/restaurant/:restaurantId', getRestaurantReviews);

export default router;
