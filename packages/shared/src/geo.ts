/**
 * Geographic primitives shared by everything that reasons about position.
 *
 * These used to live in two places - the city table in restaurant-service and
 * the haversine in the frontend. Live delivery tracking needs both on the
 * server as well, and a second copy of a city's coordinates is a copy that
 * drifts, so they are canonical here and re-exported where they were.
 */

/**
 * Coordinates for the cities QuickBite can serve.
 *
 * The browser turns the customer's GPS position into a city by finding the
 * nearest entry here, so the precise location never has to leave their device.
 * Tracking also falls back to these when an order has no exact coordinates,
 * which is why a restaurant in a city missing from this list still works
 * everywhere else - it just cannot be matched by "use my location", and its
 * map starts at the city centre rather than its own door.
 */
export const CITY_COORDINATES: Record<string, { lat: number; lng: number }> = {
  ahmedabad: { lat: 23.0225, lng: 72.5714 },
  bangalore: { lat: 12.9716, lng: 77.5946 },
  bengaluru: { lat: 12.9716, lng: 77.5946 },
  chandigarh: { lat: 30.7333, lng: 76.7794 },
  chennai: { lat: 13.0827, lng: 80.2707 },
  delhi: { lat: 28.6139, lng: 77.209 },
  goa: { lat: 15.2993, lng: 74.124 },
  gurgaon: { lat: 28.4595, lng: 77.0266 },
  hyderabad: { lat: 17.385, lng: 78.4867 },
  indore: { lat: 22.7196, lng: 75.8577 },
  jaipur: { lat: 26.9124, lng: 75.7873 },
  kochi: { lat: 9.9312, lng: 76.2673 },
  kolkata: { lat: 22.5726, lng: 88.3639 },
  lucknow: { lat: 26.8467, lng: 80.9462 },
  mumbai: { lat: 19.076, lng: 72.8777 },
  noida: { lat: 28.5355, lng: 77.391 },
  pune: { lat: 18.5204, lng: 73.8567 },
};

/** Case- and whitespace-insensitive key, matching how orders compare cities. */
export function cityKey(city: string): string {
  return city.trim().toLowerCase();
}

/**
 * Own-property lookup, not a plain index: a city literally named "constructor"
 * or "toString" would otherwise resolve up the prototype chain and hand back a
 * function, which spreads into a waypoint with undefined coordinates and puts a
 * broken marker on the map. City names come from restaurant records, so they are
 * user input.
 */
export function coordinatesFor(city: string): { lat: number; lng: number } | null {
  const key = cityKey(city);
  return Object.prototype.hasOwnProperty.call(CITY_COORDINATES, key)
    ? CITY_COORDINATES[key]
    : null;
}

export interface LatLng {
  lat: number;
  lng: number;
}

const EARTH_RADIUS_KM = 6371;
const toRad = (deg: number) => (deg * Math.PI) / 180;
const toDeg = (rad: number) => (rad * 180) / Math.PI;

/** Great-circle distance between two points. */
export function haversineKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Distance between two points given as objects, for the tracking paths. */
export function distanceKm(a: LatLng, b: LatLng): number {
  return haversineKm(a.lat, a.lng, b.lat, b.lng);
}

/**
 * A point `fraction` of the way along the great circle from `a` to `b`.
 * Interpolating on the sphere rather than on raw degrees keeps a long leg from
 * bowing away from the route on the map.
 */
export function interpolate(a: LatLng, b: LatLng, fraction: number): LatLng {
  const t = Math.min(1, Math.max(0, fraction));
  const phi1 = toRad(a.lat);
  const lambda1 = toRad(a.lng);
  const phi2 = toRad(b.lat);
  const lambda2 = toRad(b.lng);

  const delta = distanceKm(a, b) / EARTH_RADIUS_KM;
  // Coincident points have no bearing to interpolate along; every fraction of
  // a zero-length path is the point itself.
  if (delta === 0) return { lat: a.lat, lng: a.lng };

  const sinDelta = Math.sin(delta);
  const x0 = Math.sin((1 - t) * delta) / sinDelta;
  const x1 = Math.sin(t * delta) / sinDelta;

  const x = x0 * Math.cos(phi1) * Math.cos(lambda1) + x1 * Math.cos(phi2) * Math.cos(lambda2);
  const y = x0 * Math.cos(phi1) * Math.sin(lambda1) + x1 * Math.cos(phi2) * Math.sin(lambda2);
  const z = x0 * Math.sin(phi1) + x1 * Math.sin(phi2);

  return {
    lat: toDeg(Math.atan2(z, Math.sqrt(x * x + y * y))),
    lng: toDeg(Math.atan2(y, x)),
  };
}

/** Initial compass bearing from `a` to `b`, in degrees clockwise from north. */
export function bearing(a: LatLng, b: LatLng): number {
  const phi1 = toRad(a.lat);
  const phi2 = toRad(b.lat);
  const dLambda = toRad(b.lng - a.lng);
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/** Rejects the values a bad GPS fix or a hostile client can produce. */
export function isValidLatLng(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}
