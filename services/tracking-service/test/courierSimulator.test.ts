import { beforeEach, describe, expect, it, vi } from 'vitest';
import { distanceKm } from '@quickbite/shared';
import type { SimulationState } from '../src/utils/positionStore';

const listSimulations = vi.fn();
const savePosition = vi.fn();
const stopSimulation = vi.fn();
const publishEvent = vi.fn();

vi.mock('../src/utils/positionStore', () => ({
  listSimulations: (...a: unknown[]) => listSimulations(...a),
  savePosition: (...a: unknown[]) => savePosition(...a),
  stopSimulation: (...a: unknown[]) => stopSimulation(...a),
}));
vi.mock('../src/config/kafka', () => ({
  publishEvent: (...a: unknown[]) => publishEvent(...a),
  KAFKA_TOPICS: { DELIVERY_LOCATION: 'delivery.location' },
}));

const { hasArrived, positionAt, simulatedPosition, startCourierSimulator, tick } = await import(
  '../src/jobs/courierSimulator'
);
const { SIMULATION_ENABLED, SIM_TICK_SECONDS } = await import('../src/config/tracking');

const START = Date.UTC(2026, 0, 1, 12, 0, 0);
const FROM = { lat: 18.51, lng: 73.84 };
const TO = { lat: 18.53, lng: 73.86 };

function state(overrides: Partial<SimulationState> = {}): SimulationState {
  return {
    orderId: 'order-1',
    userId: 'customer-1',
    driverId: 'driver-1',
    from: FROM,
    to: TO,
    startedAt: new Date(START).toISOString(),
    durationMs: 8 * 60_000,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  listSimulations.mockResolvedValue([]);
  savePosition.mockResolvedValue(undefined);
  stopSimulation.mockResolvedValue(undefined);
  publishEvent.mockResolvedValue(undefined);
});

describe('positionAt', () => {
  it('starts at the restaurant', () => {
    const point = positionAt(state(), 0);
    expect(point.lat).toBeCloseTo(FROM.lat, 5);
    expect(point.lng).toBeCloseTo(FROM.lng, 5);
  });

  it('ends at the destination', () => {
    const point = positionAt(state(), 8 * 60_000);
    expect(point.lat).toBeCloseTo(TO.lat, 5);
    expect(point.lng).toBeCloseTo(TO.lng, 5);
  });

  it('is halfway along at half the duration', () => {
    const mid = positionAt(state(), 4 * 60_000);
    expect(distanceKm(FROM, mid)).toBeCloseTo(distanceKm(mid, TO), 2);
  });

  it('gets steadily closer to the destination', () => {
    const s = state();
    const distances = [0, 2, 4, 6, 8].map((min) => distanceKm(positionAt(s, min * 60_000), TO));
    for (let i = 1; i < distances.length; i++) {
      expect(distances[i]).toBeLessThan(distances[i - 1]);
    }
  });

  it('does not overshoot past the destination', () => {
    // Derived from the clock, so a late tick must clamp rather than sail on.
    const point = positionAt(state(), 100 * 60_000);
    expect(point.lat).toBeCloseTo(TO.lat, 5);
  });

  it('treats a zero duration as already arrived rather than dividing by zero', () => {
    const point = positionAt(state({ durationMs: 0 }), 0);
    expect(point.lat).toBeCloseTo(TO.lat, 5);
  });
});

describe('hasArrived', () => {
  it('is false mid-trip and true at the end', () => {
    expect(hasArrived(state(), 4 * 60_000)).toBe(false);
    expect(hasArrived(state(), 8 * 60_000)).toBe(true);
    expect(hasArrived(state(), 9 * 60_000)).toBe(true);
  });
});

describe('simulatedPosition', () => {
  it('labels itself simulated, never gps', () => {
    expect(simulatedPosition(state(), START).source).toBe('simulated');
  });

  it('faces the destination', () => {
    const position = simulatedPosition(state(), START + 60_000);
    // Travelling north-east, so the bearing is in the first quadrant.
    expect(position.heading).toBeGreaterThan(0);
    expect(position.heading).toBeLessThan(90);
  });

  it('reports a plausible speed derived from the trip, not from tick jitter', () => {
    const position = simulatedPosition(state(), START + 60_000);
    expect(position.speedKph).toBeGreaterThan(0);
    expect(position.speedKph).toBeLessThan(100);
  });

  it('timestamps the fix with now, so it is never stale on arrival', () => {
    expect(simulatedPosition(state(), START + 60_000).recordedAt).toBe(
      new Date(START + 60_000).toISOString()
    );
  });

  it('clamps a clock that has gone backwards to the start of the trip', () => {
    const position = simulatedPosition(state(), START - 60_000);
    expect(position.lat).toBeCloseTo(FROM.lat, 5);
  });
});

describe('tick', () => {
  it('does nothing when no simulation is running', async () => {
    expect(await tick(START)).toBe(0);
    expect(savePosition).not.toHaveBeenCalled();
  });

  it('writes through the same store a real ping uses', async () => {
    listSimulations.mockResolvedValue([state()]);
    await tick(START + 60_000);

    expect(savePosition).toHaveBeenCalledWith('order-1', expect.objectContaining({ source: 'simulated' }));
  });

  it('publishes the same event a real ping publishes', async () => {
    listSimulations.mockResolvedValue([state()]);
    await tick(START + 60_000);

    expect(publishEvent).toHaveBeenCalledWith(
      'delivery.location',
      expect.objectContaining({ orderId: 'order-1', userId: 'customer-1', driverId: 'driver-1' })
    );
  });

  it('advances every running simulation', async () => {
    listSimulations.mockResolvedValue([state(), state({ orderId: 'order-2' })]);
    expect(await tick(START + 60_000)).toBe(2);
    expect(savePosition).toHaveBeenCalledTimes(2);
  });

  it('keeps going mid-trip', async () => {
    listSimulations.mockResolvedValue([state()]);
    await tick(START + 60_000);

    expect(stopSimulation).not.toHaveBeenCalled();
  });

  it('stops itself at the door', async () => {
    listSimulations.mockResolvedValue([state()]);
    await tick(START + 9 * 60_000);

    expect(stopSimulation).toHaveBeenCalledWith('order-1');
  });

  it('carries on with the others when one fails', async () => {
    listSimulations.mockResolvedValue([state(), state({ orderId: 'order-2' })]);
    savePosition.mockRejectedValueOnce(new Error('redis down'));

    expect(await tick(START + 60_000)).toBe(1);
    expect(savePosition).toHaveBeenCalledTimes(2);
  });
});

describe('startCourierSimulator', () => {
  it('is enabled in tests, so the ticker is wired up', () => {
    // NODE_ENV is not production here, which is what turns it on by default.
    expect(SIMULATION_ENABLED).toBe(true);
  });

  it('returns a timer and advances the couriers on its interval', async () => {
    vi.useFakeTimers();
    listSimulations.mockResolvedValue([state()]);
    const timer = startCourierSimulator();

    expect(timer).not.toBeNull();
    await vi.advanceTimersByTimeAsync(SIM_TICK_SECONDS * 1000 + 50);
    expect(savePosition).toHaveBeenCalled();

    clearInterval(timer!);
    vi.useRealTimers();
  });

  it('does not let a tick failure escape the interval', async () => {
    vi.useFakeTimers();
    listSimulations.mockRejectedValue(new Error('redis down'));
    const timer = startCourierSimulator();

    // A rejection escaping the interval callback would surface here as an
    // unhandled rejection and fail the run; the tick has to swallow it so a
    // Redis blip does not take the ticker down for every other delivery.
    await vi.advanceTimersByTimeAsync(SIM_TICK_SECONDS * 1000 + 50);
    expect(savePosition).not.toHaveBeenCalled();

    clearInterval(timer!);
    vi.useRealTimers();
  });
});
