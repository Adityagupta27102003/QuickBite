/**
 * Tuning for the delivery estimate and for how long a position stays
 * believable. All of it is environment-overridable because the right numbers
 * depend on the city, and none of it is a secret.
 */

function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * A fix older than this is shown as "last seen", not as where the driver is.
 * It is also the Redis TTL, so a finished or abandoned delivery stops being
 * reported without anything having to clean up after it.
 */
export const POSITION_TTL_SECONDS = num('TRACKING_POSITION_TTL_SECONDS', 15 * 60);

/** Fixes older than this are still returned, but flagged stale. */
export const STALE_AFTER_SECONDS = num('TRACKING_STALE_AFTER_SECONDS', 90);

/** How many recent fixes to keep for the trail drawn behind the marker. */
export const TRAIL_MAX_POINTS = Math.floor(num('TRACKING_TRAIL_MAX_POINTS', 60));

/** Assumed average speed through city traffic, for the ETA. */
export const AVG_SPEED_KPH = num('TRACKING_AVG_SPEED_KPH', 20);

/**
 * Roads are longer than the straight line between two points. Until a real
 * routing API is plugged in, the straight-line distance is multiplied by this
 * so the ETA is not systematically optimistic.
 */
export const ROAD_FACTOR = num('TRACKING_ROAD_FACTOR', 1.35);

/** Inside this radius the driver is "arriving", not "N minutes away". */
export const ARRIVAL_RADIUS_KM = num('TRACKING_ARRIVAL_RADIUS_KM', 0.15);

/** How often the simulated courier advances, when one is running. */
export const SIM_TICK_SECONDS = num('TRACKING_SIM_TICK_SECONDS', 5);

/** How long a simulated courier takes to cover the whole route. */
export const SIM_TRIP_MINUTES = num('TRACKING_SIM_TRIP_MINUTES', 8);

/**
 * The simulated courier is a demo and test aid: it lets one person watch live
 * tracking work without a second device, and lets the smoke test assert on a
 * moving driver. A fabricated position is worse than none in production, so it
 * is on by default everywhere except there, and TRACKING_SIMULATION_ENABLED
 * overrides either way. Every position it produces is labelled `simulated`, all
 * the way to the badge on the customer's map.
 */
export const SIMULATION_ENABLED =
  process.env.TRACKING_SIMULATION_ENABLED === 'true'
    ? true
    : process.env.TRACKING_SIMULATION_ENABLED === 'false'
      ? false
      : process.env.NODE_ENV !== 'production';
