import { DeliveryTracking, LatLng } from '@quickbite/shared';

/**
 * Presentation logic for the delivery map, kept out of the components so it can
 * be tested without mounting Leaflet.
 */

/** Tile source. Blank env falls back to OpenStreetMap, which needs no API key. */
export const TILE_URL =
  import.meta.env.VITE_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

export const TILE_ATTRIBUTION =
  import.meta.env.VITE_MAP_ATTRIBUTION ||
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

/** What to say about arrival, given an ETA in whole minutes. */
export function formatEta(minutes: number | null): string | null {
  if (minutes == null) return null;
  if (minutes <= 0) return 'Arriving now';
  if (minutes === 1) return '1 min away';
  if (minutes < 60) return `${minutes} mins away`;

  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const hourPart = hours === 1 ? '1 hr' : `${hours} hrs`;
  return rest === 0 ? `${hourPart} away` : `${hourPart} ${rest} min away`;
}

export function formatDistance(km: number | null): string | null {
  if (km == null) return null;
  return km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`;
}

/** "just now" / "20s ago" / "4 min ago", for how fresh the last fix is. */
export function formatAge(recordedAt: string, now = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - new Date(recordedAt).getTime()) / 1000));
  if (seconds < 10) return 'just now';
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  return minutes === 1 ? '1 min ago' : `${minutes} min ago`;
}

/**
 * The one line that says where the order is.
 *
 * Deliberately never claims a position it does not have: with no driver fix the
 * answer is about the order, not the map, and a stale fix is reported as the
 * last known one rather than as the driver's current spot.
 */
export function describeProgress(tracking: DeliveryTracking): string {
  if (!tracking.trackable) return 'Your order is not out for delivery yet.';
  if (!tracking.driver) return 'Your delivery partner has not shared their location yet.';
  if (tracking.stale) return `Last seen ${formatAge(tracking.driver.recordedAt)}.`;

  const eta = formatEta(tracking.etaMinutes);
  return eta ? `Your delivery partner is ${eta.toLowerCase()}.` : 'Your delivery partner is on the way.';
}

/** True when either end of the route is a city centre standing in for an address. */
export function hasApproximatePoint(tracking: DeliveryTracking): boolean {
  return !!tracking.origin?.approximate || !!tracking.destination?.approximate;
}

/**
 * The line still to be covered.
 *
 * Drawn from wherever the courier is right now rather than from the route the
 * server last returned. A live position arrives over the socket between polls,
 * so using the stored route would leave the dashed line starting at a point the
 * marker has already left. Straight to the destination is the same estimate the
 * server made - only re-anchored - and at city scale the two are the same line.
 */
export function remainingLine(tracking: DeliveryTracking): LatLng[] {
  if (!tracking.destination) return [];
  const destination = { lat: tracking.destination.lat, lng: tracking.destination.lng };

  if (tracking.driver) return [{ lat: tracking.driver.lat, lng: tracking.driver.lng }, destination];
  return tracking.route?.points ?? [];
}

/**
 * Every point the map must keep in view. Leaflet needs at least two to fit
 * bounds, so a single point is returned alone and the caller centres on it.
 */
export function pointsToFit(tracking: DeliveryTracking): LatLng[] {
  const points: LatLng[] = [];
  if (tracking.origin) points.push({ lat: tracking.origin.lat, lng: tracking.origin.lng });
  if (tracking.destination) points.push({ lat: tracking.destination.lat, lng: tracking.destination.lng });
  if (tracking.driver) points.push({ lat: tracking.driver.lat, lng: tracking.driver.lng });
  return points;
}
