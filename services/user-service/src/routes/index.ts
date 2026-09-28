import { Router } from 'express';
import { register, login, refreshToken, logout } from '../controllers/auth.controller';
import { forgotPassword, resetPassword } from '../controllers/passwordReset.controller';
import { getUserContact } from '../controllers/internal.controller';
import {
  getProfile,
  updateProfile,
  addAddress,
  getAddresses,
  deleteAddress,
  setDefaultAddress,
} from '../controllers/user.controller';
import { authenticate } from '../middleware/auth.middleware';
import { requireInternalToken } from '../middleware/internal.middleware';

const router = Router();

// Auth routes (public)
router.post('/auth/register', register);
router.post('/auth/login', login);
router.post('/auth/refresh', refreshToken);
router.post('/auth/logout', authenticate, logout);
router.post('/auth/forgot-password', forgotPassword);
router.post('/auth/reset-password', resetPassword);

// User routes (protected)
router.get('/users/me', authenticate, getProfile);
router.patch('/users/me', authenticate, updateProfile);
router.get('/users/me/addresses', authenticate, getAddresses);
router.post('/users/me/addresses', authenticate, addAddress);
router.patch('/users/me/addresses/:addressId/default', authenticate, setDefaultAddress);
router.delete('/users/me/addresses/:addressId', authenticate, deleteAddress);

export default router;

/**
 * Service-to-service routes, mounted at /internal rather than /api/v1 so the
 * gateway - which only forwards /api/v1/* - never exposes them.
 */
export const internalRouter = Router();
internalRouter.use(requireInternalToken);
internalRouter.get('/users/:id/contact', getUserContact);
