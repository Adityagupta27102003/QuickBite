import { Router } from 'express';
import { UserRole } from '@quickbite/shared';
import {
  placeOrder,
  getMyOrders,
  getRestaurantOrders,
  getAvailableOrders,
  getOrder,
  updateOrderStatus,
} from '../controllers/order.controller';
import { authenticate, requireRole } from '../middleware/auth.middleware';

const router = Router();

router.post('/orders', authenticate, requireRole(UserRole.CUSTOMER), placeOrder);
router.get('/orders/my', authenticate, requireRole(UserRole.CUSTOMER), getMyOrders);
router.get('/orders/available', authenticate, requireRole(UserRole.DRIVER), getAvailableOrders);
router.get('/orders/restaurant/:restaurantId', authenticate, requireRole(UserRole.RESTAURANT_OWNER), getRestaurantOrders);
router.get('/orders/:id', authenticate, getOrder);
router.patch('/orders/:id/status', authenticate, updateOrderStatus);

export default router;
