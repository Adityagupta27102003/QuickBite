import { randomUUID } from 'crypto';
import redis from '../config/redis';

const MAX_PER_USER = 100;
const TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days

export interface StoredNotification {
  id: string;
  userId: string;
  type: string;
  title: string;
  message: string;
  metadata?: Record<string, unknown>;
  read: boolean;
  timestamp: string;
  createdAt: string;
}

const notifKey = (id: string) => `notification:${id}`;
const userListKey = (userId: string) => `notifications:${userId}`;
const unreadKey = (userId: string) => `notifications:unread:${userId}`;

export async function saveNotification(input: {
  userId: string;
  type: string;
  title: string;
  message: string;
  metadata?: Record<string, unknown>;
  timestamp: string;
}): Promise<StoredNotification> {
  const notification: StoredNotification = {
    ...input,
    id: randomUUID(),
    read: false,
    createdAt: new Date().toISOString(),
  };

  await redis
    .pipeline()
    .setex(notifKey(notification.id), TTL_SECONDS, JSON.stringify(notification))
    .lpush(userListKey(input.userId), notification.id)
    .ltrim(userListKey(input.userId), 0, MAX_PER_USER - 1)
    .incr(unreadKey(input.userId))
    .exec();

  return notification;
}

export async function listNotifications(
  userId: string,
  page: number,
  limit: number
): Promise<{ data: StoredNotification[]; total: number }> {
  const start = (page - 1) * limit;
  const end = start + limit - 1;

  const [ids, total] = await Promise.all([
    redis.lrange(userListKey(userId), start, end),
    redis.llen(userListKey(userId)),
  ]);
  if (ids.length === 0) return { data: [], total };

  const raw = await redis.mget(...ids.map(notifKey));
  const data = raw.filter((r): r is string => r !== null).map((r) => JSON.parse(r) as StoredNotification);
  return { data, total };
}

export async function markAsRead(userId: string, id: string): Promise<StoredNotification | null> {
  const raw = await redis.get(notifKey(id));
  if (!raw) return null;

  const notification = JSON.parse(raw) as StoredNotification;
  if (notification.userId !== userId) return null;
  if (notification.read) return notification;

  notification.read = true;
  await redis.setex(notifKey(id), TTL_SECONDS, JSON.stringify(notification));
  await redis.decr(unreadKey(userId));
  return notification;
}

export async function getUnreadCount(userId: string): Promise<number> {
  const count = await redis.get(unreadKey(userId));
  return count ? parseInt(count, 10) : 0;
}
