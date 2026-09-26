import { Router } from 'express';
import { UserRole } from '@quickbite/shared';
import { authenticate, requireRole } from '../middleware/auth.middleware';
import {
  getCapabilities,
  getTracking,
  reportPosition,
  setSimulation,
} from '../controllers/tracking.controller';

const router = Router();
const driverOnly = [authenticate, requireRole(UserRole.DRIVER)];

router.get('/tracking/capabilities', authenticate, getCapabilities);

// Readable by whoever order-service lets read the order: the customer waiting
// for it, the restaurant that cooked it, and the driver carrying it.
router.get('/tracking/orders/:orderId', authenticate, getTracking);

router.post('/tracking/orders/:orderId/position', ...driverOnly, reportPosition);
router.post('/tracking/orders/:orderId/simulate', ...driverOnly, setSimulation);

export default router;
