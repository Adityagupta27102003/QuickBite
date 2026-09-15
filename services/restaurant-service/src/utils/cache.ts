import redis from '../config/redis';

// Cache keys live here because both the HTTP controllers and the Kafka
// consumer (which updates ratings) need to invalidate the same entries -
// duplicating the key strings in two places would let them drift silently.

const LIST_VERSION_KEY = 'restaurants:list:version';

export const LIST_TTL = 60;
export const DETAIL_TTL = 300;
export const MENU_TTL = 120;

export const detailCacheKey = (id: string) => `restaurant:${id}`;
export const menuCacheKey = (restaurantId: string) => `menu:${restaurantId}`;

/** List results are cached per query, keyed off this counter so a single
 *  write invalidates every cached query without needing a Redis SCAN. */
export async function getListVersion(): Promise<string> {
  return (await redis.get(LIST_VERSION_KEY)) ?? '1';
}

export async function bumpListVersion(): Promise<void> {
  await redis.incr(LIST_VERSION_KEY);
}

/** Drops a restaurant's cached detail doc and invalidates every cached list. */
export async function invalidateRestaurant(id: string): Promise<void> {
  await Promise.all([redis.del(detailCacheKey(id)), bumpListVersion()]);
}
