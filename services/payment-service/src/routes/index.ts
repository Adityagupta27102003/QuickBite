import { Router } from 'express';
import { UserRole } from '@quickbite/shared';
import { getPaymentForOrder, getTestInstruments, payForOrder } from '../controllers/payment.controller';
import { authenticate, requireRole } from '../middleware/auth.middleware';

const router = Router();
const customerOnly = [authenticate, requireRole(UserRole.CUSTOMER)];

router.get('/payments/test-instruments', getTestInstruments);
router.get('/payments/order/:orderId', ...customerOnly, getPaymentForOrder);
router.post('/payments/order/:orderId/pay', ...customerOnly, payForOrder);

export default router;
