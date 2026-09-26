/**
 * The city table now lives in @quickbite/shared, because tracking-service needs
 * the same coordinates to fall back on when an order has no exact position, and
 * a second copy is a copy that drifts. Re-exported here so every caller and test
 * in this service keeps its import, and so this stays the place the README says
 * to look when adding a city.
 */
export { CITY_COORDINATES, cityKey, coordinatesFor } from '@quickbite/shared';

/**
 * Escapes a string for literal use inside a RegExp. User input must never be
 * interpreted as a pattern: `.*` would match every city, and a crafted
 * pattern can make the regex engine run for a very long time.
 */
export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** An exact, case-insensitive, whitespace-tolerant match on a city name. */
export function cityMatcher(city: string): RegExp {
  return new RegExp(`^\\s*${escapeRegex(city.trim())}\\s*$`, 'i');
}
