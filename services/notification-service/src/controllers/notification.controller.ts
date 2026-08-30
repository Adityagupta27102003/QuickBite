import { Response } from 'express';
import { z } from 'zod';
import { successResponse, errorResponse } from '@quickbite/shared';
import { AuthRequest } from '../middleware/auth.middleware';
import { listNotifications, markAsRead, getUnreadCount } from '../utils/notificationStore';

const ListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(50).optional().default(20),
});

export async function getNotifications(req: AuthRequest, res: Response) {
  try {
    const parsed = ListQuerySchema.safeParse(req.query);
    if (!parsed.success) return res.status(400).json(errorResponse(parsed.error.errors[0].message));
    const { page, limit } = parsed.data;

    const { data, total } = await listNotifications(req.user!.userId, page, limit);
    return res.json(successResponse({ data, total, page, limit, totalPages: Math.ceil(total / limit) }));
  } catch (err) {
    console.error('getNotifications error:', err);
    return res.status(500).json(errorResponse('Internal server error'));
  }
}

export async function markNotificationRead(req: AuthRequest, res: Response) {
  try {
    const { id } = req.params;
    const notification = await markAsRead(req.user!.userId, id);
    if (!notification) return res.status(404).json(errorResponse('Notification not found'));
    return res.json(successResponse(notification, 'Marked as read'));
  } catch (err) {
    console.error('markNotificationRead error:', err);
    return res.status(500).json(errorResponse('Internal server error'));
  }
}

export async function getUnread(req: AuthRequest, res: Response) {
  try {
    const count = await getUnreadCount(req.user!.userId);
    return res.json(successResponse({ count }));
  } catch (err) {
    console.error('getUnread error:', err);
    return res.status(500).json(errorResponse('Internal server error'));
  }
}
