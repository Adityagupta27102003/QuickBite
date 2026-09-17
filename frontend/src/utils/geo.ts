import { City } from '../types';

/**
 * A customer counts as "in" a city when they are within this distance of its
 * centre - roughly a metro area. Beyond it they are between cities, and
 * guessing would put them in a city whose restaurants cannot reach them.
 */
export const DELIVERY_RADIUS_KM = 50;

const EARTH_RADIUS_KM = 6371;
const toRad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance between two points. */
export function haversineKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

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
