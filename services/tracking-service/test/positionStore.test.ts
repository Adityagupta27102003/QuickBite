import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DriverPosition } from '@quickbite/shared';
import { mockRedis } from './helpers';

const redis = mockRedis();
vi.mock('../src/config/redis', () => ({ default: redis }));

const store = await import('../src/utils/positionStore');
const { TRAIL_MAX_POINTS } = await import('../src/config/tracking');

function position(overrides: Partial<DriverPosition> = {}): DriverPosition {
  return {
    lat: 18.52,
    lng: 73.85,
    heading: 90,
    speedKph: 20,
    accuracyM: 8,
    source: 'gps',
    recordedAt: new Date().toISOString(),
    ...overrides,
  };
}

beforeEach(() => {
  redis.strings.clear();
  redis.lists.clear();
  redis.sets.clear();
  vi.clearAllMocks();
});

describe('positions', () => {
  it('round-trips the latest fix', async () => {
    await store.savePosition('order-1', position({ lat: 18.6 }));
    expect(await store.getPosition('order-1')).toMatchObject({ lat: 18.6 });
  });

  it('returns nothing for an order that was never tracked', async () => {
    expect(await store.getPosition('order-unknown')).toBeNull();
  });

  it('keeps only the newest fix', async () => {
    await store.savePosition('order-1', position({ lat: 18.51 }));
    await store.savePosition('order-1', position({ lat: 18.55 }));
    expect(await store.getPosition('order-1')).toMatchObject({ lat: 18.55 });
  });

  it('survives a corrupt value rather than throwing at the caller', async () => {
    redis.strings.set('tracking:position:order-1', 'not json');
    expect(await store.getPosition('order-1')).toBeNull();
  });

  it('keys each order separately', async () => {
    await store.savePosition('order-1', position({ lat: 18.51 }));
    await store.savePosition('order-2', position({ lat: 19.07 }));
    expect(await store.getPosition('order-1')).toMatchObject({ lat: 18.51 });
    expect(await store.getPosition('order-2')).toMatchObject({ lat: 19.07 });
  });
});

describe('trail', () => {
  it('is empty before anything is reported', async () => {
    expect(await store.getTrail('order-1')).toEqual([]);
  });

  it('comes back oldest first, which is the order a polyline wants', async () => {
    await store.savePosition('order-1', position({ lat: 18.51 }));
    await store.savePosition('order-1', position({ lat: 18.52 }));
    await store.savePosition('order-1', position({ lat: 18.53 }));

    expect((await store.getTrail('order-1')).map((p) => p.lat)).toEqual([18.51, 18.52, 18.53]);
  });

  it('is capped, so a long delivery cannot grow without bound', async () => {
    for (let i = 0; i < TRAIL_MAX_POINTS + 25; i++) {
      await store.savePosition('order-1', position({ lat: 18.5 + i / 10_000 }));
    }
    expect((await store.getTrail('order-1')).length).toBe(TRAIL_MAX_POINTS);
  });

  it('drops the oldest points when capped, not the newest', async () => {
    for (let i = 0; i < TRAIL_MAX_POINTS + 5; i++) {
      await store.savePosition('order-1', position({ lat: 18.5 + i / 10_000 }));
    }
    const trail = await store.getTrail('order-1');
    expect(trail[trail.length - 1].lat).toBeCloseTo(18.5 + (TRAIL_MAX_POINTS + 4) / 10_000, 6);
  });

  it('skips an unparseable entry instead of emitting NaN coordinates', async () => {
    redis.lists.set('tracking:trail:order-1', ['18.52,73.85', 'garbage', '18.51,73.84']);
    const trail = await store.getTrail('order-1');
    expect(trail).toHaveLength(2);
    expect(trail.every((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))).toBe(true);
  });
});

describe('clearTracking', () => {
  it('removes the position, the trail and any simulation', async () => {
    await store.savePosition('order-1', position());
    await store.startSimulation({
      orderId: 'order-1',
      userId: 'customer-1',
      driverId: 'driver-1',
      from: { lat: 18.51, lng: 73.84 },
      to: { lat: 18.53, lng: 73.86 },
      startedAt: new Date().toISOString(),
      durationMs: 60_000,
    });

    await store.clearTracking('order-1');

    expect(await store.getPosition('order-1')).toBeNull();
    expect(await store.getTrail('order-1')).toEqual([]);
    expect(await store.getSimulation('order-1')).toBeNull();
    expect(await store.listSimulations()).toEqual([]);
  });

  it('is a no-op for an untracked order, so a redelivered event costs nothing', async () => {
    await expect(store.clearTracking('order-never-seen')).resolves.toBeUndefined();
  });
});

describe('simulations', () => {
  const simulation = {
    orderId: 'order-1',
    userId: 'customer-1',
    driverId: 'driver-1',
    from: { lat: 18.51, lng: 73.84 },
    to: { lat: 18.53, lng: 73.86 },
    startedAt: new Date().toISOString(),
    durationMs: 60_000,
  };

  it('round-trips one and lists it as active', async () => {
    await store.startSimulation(simulation);
    expect(await store.getSimulation('order-1')).toMatchObject({ orderId: 'order-1' });
    expect(await store.listSimulations()).toHaveLength(1);
  });

  it('stops listing one that has been stopped', async () => {
    await store.startSimulation(simulation);
    await store.stopSimulation('order-1');
    expect(await store.listSimulations()).toEqual([]);
  });

  it('hands over to a real device: stops the simulation and drops its trail, keeping the position', async () => {
    await store.startSimulation(simulation);
    await store.savePosition('order-1', position({ source: 'simulated' }));

    await store.handOverFromSimulation('order-1');

    expect(await store.getSimulation('order-1')).toBeNull();
    expect(await store.listSimulations()).toEqual([]);
    expect(await store.getTrail('order-1')).toEqual([]);
    // The next real fix replaces this; until then the customer still sees something.
    expect(await store.getPosition('order-1')).not.toBeNull();
  });

  it('lists nothing when none are running', async () => {
    expect(await store.listSimulations()).toEqual([]);
  });

  it('prunes an index entry whose state has expired, so the index cannot grow', async () => {
    await store.startSimulation(simulation);
    // The TTL lapses on the state but the set member remains, which is exactly
    // what happens in Redis when a simulation is abandoned.
    redis.strings.delete('tracking:sim:order-1');

    expect(await store.listSimulations()).toEqual([]);
    // The pruning is the point: the stale member is gone from the index too.
    expect(await redis.smembers('tracking:sim:active')).toEqual([]);
  });

  it('survives a corrupt state value', async () => {
    redis.strings.set('tracking:sim:order-1', '{broken');
    expect(await store.getSimulation('order-1')).toBeNull();
  });
});
