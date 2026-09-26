import {
  Address,
  DeliveryTracking,
  DriverPosition,
  LatLng,
  OrderStatus,
  TrackingWaypoint,
  coordinatesFor,
  distanceKm,
  isValidLatLng,
} from '@quickbite/shared';
import { STALE_AFTER_SECONDS } from '../config/tracking';
import { buildRoute, estimateEtaMinutes, estimateRoadKm } from '../routing/straightLineRouter';
import type { RestaurantLocation } from '../clients/restaurantClient';
import type { TrackedOrder } from '../clients/orderClient';

/**
 * Turning an order into something drawable.
 *
 * Most of the difficulty is that coordinates are optional everywhere: an
 * address saved before the pin picker existed has none, a seeded restaurant may
 * have none, and a city we do not know the centre of has none either. Rather
 * than refusing to show a map, each end of the route degrades - exact point,
 * then city centre marked `approximate`, then nothing - and the UI says which
 * it got. A confidently wrong pin is worse than an admitted vague one.
 */

/**
 * Whether a fix is too old to present as "where they are now".
 *
 * A corrupt timestamp counts as stale: the one thing worse than an old position
 * is an old position shown as current.
 */
export function isStale(position: DriverPosition, now = Date.now()): boolean {
  const recordedAt = new Date(position.recordedAt).getTime();
  if (!Number.isFinite(recordedAt)) return true;
  return now - recordedAt > STALE_AFTER_SECONDS * 1000;
}

function exact(lat: unknown, lng: unknown): LatLng | null {
  return isValidLatLng(lat, lng) ? { lat: lat as number, lng: lng as number } : null;
}

export function resolveDestination(address: Address): TrackingWaypoint | null {
  const point = exact(address.lat, address.lng);
  if (point) return { ...point, label: address.street, approximate: false };

  const centre = address.city ? coordinatesFor(address.city) : null;
  if (centre) return { ...centre, label: address.street, approximate: true };

  return null;
}

export function resolveOrigin(restaurant: RestaurantLocation | null): TrackingWaypoint | null {
  if (!restaurant) return null;

  const point = exact(restaurant.lat, restaurant.lng);
  if (point) return { ...point, label: restaurant.name, approximate: false };

  const centre = restaurant.city ? coordinatesFor(restaurant.city) : null;
  if (centre) return { ...centre, label: restaurant.name, approximate: true };

  return null;
}

/** A driver may report position only while they are actually carrying the order. */
export function isTrackable(status: OrderStatus): boolean {
  return status === OrderStatus.PICKED_UP;
}

export function buildTracking(input: {
  order: TrackedOrder;
  restaurant: RestaurantLocation | null;
  position: DriverPosition | null;
  trail: LatLng[];
  simulated: boolean;
  now?: number;
}): DeliveryTracking {
  const { order, restaurant, position, trail, simulated } = input;
  const now = input.now ?? Date.now();

  const origin = resolveOrigin(restaurant);
  const destination = resolveDestination(order.delivery_address);
  const trackable = isTrackable(order.status);
  const stale = position ? isStale(position, now) : false;

  // The route is drawn from wherever the order currently is. A stale fix is
  // still the best guess at where the driver set off from, so it beats jumping
  // the line back to the restaurant.
  const from: LatLng | null = position ?? origin;

  const route = from && destination ? buildRoute(from, destination) : null;
  const distanceRemainingKm =
    from && destination ? Number(estimateRoadKm(from, destination).toFixed(2)) : null;
  const etaMinutes = from && destination && trackable ? estimateEtaMinutes(from, destination) : null;

  return {
    orderId: order.id,
    status: order.status,
    trackable,
    origin,
    destination,
    route,
    driver: position,
    trail,
    stale,
    etaMinutes,
    distanceRemainingKm,
    simulated,
  };
}

/**
 * Rejects a fix that cannot be true: a jump no vehicle could make in the time
 * since the last one. A single bad GPS reading otherwise throws the marker
 * across the city and ruins the trail behind it.
 */
const MAX_PLAUSIBLE_KPH = 200;

export function isPlausibleJump(
  previous: DriverPosition | null,
  next: { lat: number; lng: number },
  nextAt: number
): boolean {
  // A simulated fix says nothing about where the real device can be, so the
  // first real fix after a simulation is accepted and takes over from it.
  if (!previous || previous.source === 'simulated') return true;
  const previousAt = new Date(previous.recordedAt).getTime();
  if (!Number.isFinite(previousAt)) return true;

  const elapsedHours = (nextAt - previousAt) / 3_600_000;
  // Two fixes in the same instant cannot be checked for speed; accept, since
  // the position itself is already validated.
  if (elapsedHours <= 0) return true;

  return distanceKm(previous, next) / elapsedHours <= MAX_PLAUSIBLE_KPH;
}
