import { apiFetch } from './client';
import { AppNotification, Paginated } from '../types';

export function getNotifications(page = 1, limit = 20): Promise<Paginated<AppNotification>> {
  return apiFetch(`/notifications?page=${page}&limit=${limit}`);
}

export function getUnreadCount(): Promise<{ count: number }> {
  return apiFetch('/notifications/unread-count');
}

export function markNotificationRead(id: string): Promise<AppNotification> {
  return apiFetch(`/notifications/${id}/read`, { method: 'PATCH' });
}
