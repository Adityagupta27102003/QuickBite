import { haversineKm } from '@quickbite/shared';
import { City } from '../types';

// The great-circle distance is shared with the services now - tracking needs
// the same maths server-side - but it is re-exported here so the city matching
// below and its callers keep reading as one module.
export { haversineKm };

/**
 * A customer counts as "in" a city when they are within this distance of its
 * centre - roughly a metro area. Beyond it they are between cities, and
 * guessing would put them in a city whose restaurants cannot reach them.
 */
export const DELIVERY_RADIUS_KM = 50;

export type CityMatch =
  | { kind: 'inside'; city: City; distanceKm: number }
  | { kind: 'outside'; nearest: City; distanceKm: number }
  | { kind: 'none' };

/**
 * Matches a position to the nearest served city. Runs entirely in the browser,
 * so the customer's precise coordinates are never sent to the server.
 */
export function matchCity(cities: City[], lat: number, lng: number, radiusKm = DELIVERY_RADIUS_KM): CityMatch {
  let best: { city: City; distanceKm: number } | null = null;
  for (const city of cities) {
    if (city.lat == null || city.lng == null) continue;
    const distanceKm = haversineKm(lat, lng, city.lat, city.lng);
    if (!best || distanceKm < best.distanceKm) best = { city, distanceKm };
  }
  if (!best) return { kind: 'none' };
  return best.distanceKm <= radiusKm
    ? { kind: 'inside', city: best.city, distanceKm: best.distanceKm }
    : { kind: 'outside', nearest: best.city, distanceKm: best.distanceKm };
}

/** The same comparison order-service uses for its delivery check. */
export function sameCity(a?: string | null, b?: string | null): boolean {
  return !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
}
