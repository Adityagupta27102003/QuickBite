import { DriverPosition, LatLng } from '@quickbite/shared';
import redis from '../config/redis';
import { POSITION_TTL_SECONDS, TRAIL_MAX_POINTS } from '../config/tracking';

/**
 * Where a delivery's positions live.
 *
 * Redis, not Postgres, and with a TTL: a driver's location is only meaningful
 * while the food is in transit, and nobody should be able to reconstruct where
 * a courier went last Tuesday. The TTL is also the cleanup - a delivered or
 * abandoned order stops being tracked without a sweeper.
 */

const positionKey = (orderId: string) => `tracking:position:${orderId}`;
const trailKey = (orderId: string) => `tracking:trail:${orderId}`;
const simKey = (orderId: string) => `tracking:sim:${orderId}`;
/** Index of running simulations, so the ticker does not scan the keyspace. */
const SIM_INDEX = 'tracking:sim:active';

export interface SimulationState {
  orderId: string;
  userId: string;
  driverId: string;
  from: LatLng;
  to: LatLng;
  startedAt: string;
  durationMs: number;
}

export async function savePosition(orderId: string, position: DriverPosition): Promise<void> {
  await redis
    .pipeline()
    .setex(positionKey(orderId), POSITION_TTL_SECONDS, JSON.stringify(position))
    // The trail is newest-first so the cap trims the oldest; callers reverse it.
    .lpush(trailKey(orderId), `${position.lat},${position.lng}`)
    .ltrim(trailKey(orderId), 0, TRAIL_MAX_POINTS - 1)
    .expire(trailKey(orderId), POSITION_TTL_SECONDS)
    .exec();
}

export async function getPosition(orderId: string): Promise<DriverPosition | null> {
  const raw = await redis.get(positionKey(orderId));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as DriverPosition;
  } catch {
    return null;
  }
}

/** Oldest fix first, which is the order a polyline wants. */
export async function getTrail(orderId: string): Promise<LatLng[]> {
  const raw = await redis.lrange(trailKey(orderId), 0, TRAIL_MAX_POINTS - 1);
  const points: LatLng[] = [];
  for (const entry of raw) {
    const [lat, lng] = entry.split(',').map(Number);
    if (Number.isFinite(lat) && Number.isFinite(lng)) points.push({ lat, lng });
  }
  return points.reverse();
}

/** Drops everything about a delivery - used when it is delivered or cancelled. */
export async function clearTracking(orderId: string): Promise<void> {
  await redis
    .pipeline()
    .del(positionKey(orderId))
    .del(trailKey(orderId))
    .del(simKey(orderId))
    .srem(SIM_INDEX, orderId)
    .exec();
}

// ─── Simulated courier ────────────────────────────────────────────

export async function startSimulation(state: SimulationState): Promise<void> {
  await redis
    .pipeline()
    .setex(simKey(state.orderId), POSITION_TTL_SECONDS, JSON.stringify(state))
    .sadd(SIM_INDEX, state.orderId)
    .exec();
}

export async function stopSimulation(orderId: string): Promise<void> {
  await redis.pipeline().del(simKey(orderId)).srem(SIM_INDEX, orderId).exec();
}

/**
 * A real device taking over from the simulated courier: the simulation stops,
 * and its trail goes with it so the map does not draw a line from the made-up
 * route to wherever the driver actually is.
 */
export async function handOverFromSimulation(orderId: string): Promise<void> {
  await redis.pipeline().del(simKey(orderId)).srem(SIM_INDEX, orderId).del(trailKey(orderId)).exec();
}

export async function getSimulation(orderId: string): Promise<SimulationState | null> {
  const raw = await redis.get(simKey(orderId));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as SimulationState;
  } catch {
    return null;
  }
}

/**
 * The orders a simulated courier is currently driving. Entries whose state has
 * expired are pruned from the index here, so it cannot grow without bound.
 */
export async function listSimulations(): Promise<SimulationState[]> {
  const orderIds = await redis.smembers(SIM_INDEX);
  if (orderIds.length === 0) return [];

  const states: SimulationState[] = [];
  const expired: string[] = [];
  for (const orderId of orderIds) {
    const state = await getSimulation(orderId);
    if (state) states.push(state);
    else expired.push(orderId);
  }
  if (expired.length > 0) await redis.srem(SIM_INDEX, ...expired);
  return states;
}
