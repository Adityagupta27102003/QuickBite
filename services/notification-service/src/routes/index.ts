import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware';
import { getNotifications, markNotificationRead, getUnread } from '../controllers/notification.controller';

const router = Router();

router.get('/notifications', authenticate, getNotifications);
router.get('/notifications/unread-count', authenticate, getUnread);
router.patch('/notifications/:id/read', authenticate, markNotificationRead);

export default router;
