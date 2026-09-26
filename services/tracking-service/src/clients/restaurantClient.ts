import redis from '../config/redis';

const RESTAURANT_SERVICE_URL = process.env.RESTAURANT_SERVICE_URL || 'http://localhost:3002';
/** A restaurant does not move; an hour of staleness costs nothing. */
const CACHE_TTL_SECONDS = 60 * 60;

export interface RestaurantLocation {
  name: string;
  city: string;
  lat: number | null;
  lng: number | null;
}

interface RestaurantResponse {
  name: string;
  address: { city: string; lat?: number | null; lng?: number | null };
}

/**
 * Where the food starts. Cached, because every poll of a tracked order needs it
 * and the answer changes about never.
 */
export async function getRestaurantLocation(restaurantId: string): Promise<RestaurantLocation | null> {
  const cacheKey = `tracking:restaurant:${restaurantId}`;
  const cached = await redis.get(cacheKey).catch(() => null);
  if (cached) {
    try {
      return JSON.parse(cached) as RestaurantLocation;
    } catch {
      // fall through and re-fetch
    }
  }

  let res: Response;
  try {
    res = await fetch(`${RESTAURANT_SERVICE_URL}/api/v1/restaurants/${encodeURIComponent(restaurantId)}`);
  } catch (err) {
    console.error('restaurant-service unreachable:', err);
    return null;
  }
  if (!res.ok) return null;

  const body = (await res.json()) as { data: RestaurantResponse };
  const location: RestaurantLocation = {
    name: body.data.name,
    city: body.data.address.city,
    lat: body.data.address.lat ?? null,
    lng: body.data.address.lng ?? null,
  };
  await redis.setex(cacheKey, CACHE_TTL_SECONDS, JSON.stringify(location)).catch(() => undefined);
  return location;
}
