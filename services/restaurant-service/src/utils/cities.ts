/**
 * Coordinates for the cities QuickBite can serve.
 *
 * The browser turns the customer's GPS position into a city by finding the
 * nearest entry here, so the precise location never has to leave their device.
 * A restaurant in a city missing from this list still works everywhere else -
 * it just cannot be matched by "use my location" until it is added.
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

export function coordinatesFor(city: string): { lat: number; lng: number } | null {
  return CITY_COORDINATES[cityKey(city)] ?? null;
}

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
