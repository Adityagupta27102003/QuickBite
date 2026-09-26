import {
  DriverPosition,
  KAFKA_TOPICS,
  LatLng,
  bearing,
  interpolate,
} from '@quickbite/shared';
import { publishEvent } from '../config/kafka';
import { SIMULATION_ENABLED, SIM_TICK_SECONDS } from '../config/tracking';
import { estimateEtaMinutes, estimateRoadKm } from '../routing/straightLineRouter';
import {
  SimulationState,
  listSimulations,
  savePosition,
  stopSimulation,
} from '../utils/positionStore';

/**
 * A courier that drives itself.
 *
 * Live tracking is the one feature you cannot see working alone: it needs a
 * second person, outdoors, with a phone. This walks a delivery along its route
 * so one developer can watch the marker move, and so the smoke test can assert
 * that a position actually reaches the customer.
 *
 * It is not a shortcut around the real path - it writes through exactly the same
 * store and publishes exactly the same event a GPS ping does, with `source` set
 * to `simulated` so every layer above, down to the badge on the map, can say
 * this is not a real courier.
 */

/**
 * Where the courier is after `elapsedMs`, as a pure function of the clock.
 *
 * Deriving the position from elapsed time rather than accumulating steps means a
 * restart, a missed tick or a slow tick cannot make the courier drift or stall -
 * it is wherever the clock says it should be.
 */
export function positionAt(state: SimulationState, elapsedMs: number): LatLng {
  const fraction = state.durationMs <= 0 ? 1 : elapsedMs / state.durationMs;
  return interpolate(state.from, state.to, fraction);
}

/** True once the courier has covered the whole route. */
export function hasArrived(state: SimulationState, elapsedMs: number): boolean {
  return elapsedMs >= state.durationMs;
}

export function simulatedPosition(state: SimulationState, now: number): DriverPosition {
  const startedAt = new Date(state.startedAt).getTime();
  const elapsedMs = Math.max(0, now - startedAt);
  const point = positionAt(state, elapsedMs);

  // Speed comes from the route and the trip duration rather than from the last
  // two points, so it does not jitter with the tick interval.
  const tripKm = estimateRoadKm(state.from, state.to);
  const tripHours = state.durationMs / 3_600_000;
  const speedKph = tripHours > 0 ? Number((tripKm / tripHours).toFixed(1)) : 0;

  return {
    lat: Number(point.lat.toFixed(6)),
    lng: Number(point.lng.toFixed(6)),
    heading: Math.round(bearing(point, state.to)),
    speedKph,
    accuracyM: 10,
    source: 'simulated',
    recordedAt: new Date(now).toISOString(),
  };
}

/** Advances every running simulation by one tick. Exported for the tests. */
export async function tick(now = Date.now()): Promise<number> {
  const states = await listSimulations();
  let moved = 0;

  for (const state of states) {
    try {
      const position = simulatedPosition(state, now);
      await savePosition(state.orderId, position);

      const etaMinutes = estimateEtaMinutes(position, state.to);
      publishEvent(KAFKA_TOPICS.DELIVERY_LOCATION, {
        orderId: state.orderId,
        userId: state.userId,
        driverId: state.driverId,
        position,
        etaMinutes,
        timestamp: position.recordedAt,
      }).catch((err) => console.error('Kafka publish error:', err));

      moved++;

      // The courier stops at the door. It does not mark the order delivered -
      // only the real driver does that, through order-service's state machine.
      const startedAt = new Date(state.startedAt).getTime();
      if (hasArrived(state, now - startedAt)) await stopSimulation(state.orderId);
    } catch (err) {
      console.error(`Simulated courier for order ${state.orderId} failed:`, err);
    }
  }

  return moved;
}

export function startCourierSimulator(): NodeJS.Timeout | null {
  if (!SIMULATION_ENABLED) {
    console.log('ℹ️  Simulated couriers disabled');
    return null;
  }

  const timer = setInterval(() => {
    tick().catch((err) => console.error('Courier simulator tick failed:', err));
  }, SIM_TICK_SECONDS * 1000);

  // A tick is housekeeping; it must never be the reason the process stays alive.
  timer.unref();
  console.log(`✅ Simulated couriers advance every ${SIM_TICK_SECONDS}s`);
  return timer;
}
