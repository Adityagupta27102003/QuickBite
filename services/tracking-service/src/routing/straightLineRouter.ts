import { LatLng, TrackingRoute, distanceKm, interpolate } from '@quickbite/shared';
import { ARRIVAL_RADIUS_KM, AVG_SPEED_KPH, ROAD_FACTOR } from '../config/tracking';

/**
 * The routing provider.
 *
 * There are no map-provider keys in this project, so routes are great-circle
 * paths and the ETA is distance over an assumed city speed. This is honest
 * rather than pretend: the route it returns is labelled `straight-line` all the
 * way to the map legend, so nobody reads a ruler as a road.
 *
 * To plug in real road routing, replace `buildRoute` with a call to OSRM,
 * Mapbox Directions or Google Directions and return the decoded polyline plus
 * that provider's own distance and duration. Nothing else in the service talks
 * to a router - the same single-file seam payment-service uses for its gateway.
 */

export const PROVIDER = 'straight-line';

/** Enough points that the path follows the earth's curve on a city-scale map. */
const ROUTE_POINTS = 24;

/** Road distance estimated from the straight line, never shorter than it. */
export function estimateRoadKm(from: LatLng, to: LatLng): number {
  return distanceKm(from, to) * ROAD_FACTOR;
}

export function buildRoute(from: LatLng, to: LatLng): TrackingRoute {
  const points: LatLng[] = [];
  for (let i = 0; i <= ROUTE_POINTS; i++) {
    points.push(interpolate(from, to, i / ROUTE_POINTS));
  }
  return {
    points,
    distanceKm: Number(estimateRoadKm(from, to).toFixed(3)),
    provider: PROVIDER,
  };
}

/**
 * Minutes until arrival.
 *
 * Returns 0 rather than a fraction once the driver is within the arrival
 * radius: "1 min" ticking down forever outside the door is worse than
 * "arriving now". Always at least 1 minute otherwise, because a sub-minute ETA
 * displayed as 0 reads as "should already be here".
 */
export function estimateEtaMinutes(from: LatLng, to: LatLng): number {
  if (distanceKm(from, to) <= ARRIVAL_RADIUS_KM) return 0;
  const minutes = (estimateRoadKm(from, to) / AVG_SPEED_KPH) * 60;
  return Math.max(1, Math.round(minutes));
}
