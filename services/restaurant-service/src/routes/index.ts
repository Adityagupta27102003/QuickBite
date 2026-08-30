import { Router } from 'express';
import { UserRole } from '@quickbite/shared';
import {
  listRestaurants,
  getRestaurant,
  getMyRestaurants,
  createRestaurant,
  updateRestaurant,
  deleteRestaurant,
} from '../controllers/restaurant.controller';
import {
  getMenu,
  addMenuItem,
  updateMenuItem,
  deleteMenuItem,
} from '../controllers/menu.controller';
import { authenticate, requireRole } from '../middleware/auth.middleware';

const router = Router();
const ownerOnly = [authenticate, requireRole(UserRole.RESTAURANT_OWNER)];

// Restaurant routes
router.get('/restaurants', listRestaurants);
router.get('/restaurants/mine', ...ownerOnly, getMyRestaurants);
router.post('/restaurants', ...ownerOnly, createRestaurant);
router.get('/restaurants/:id', getRestaurant);
router.patch('/restaurants/:id', ...ownerOnly, updateRestaurant);
router.delete('/restaurants/:id', ...ownerOnly, deleteRestaurant);

// Menu routes
router.get('/menus/:restaurantId', getMenu);
router.post('/menus/:restaurantId', ...ownerOnly, addMenuItem);
router.patch('/menus/:restaurantId/:itemId', ...ownerOnly, updateMenuItem);
router.delete('/menus/:restaurantId/:itemId', ...ownerOnly, deleteMenuItem);

export default router;
