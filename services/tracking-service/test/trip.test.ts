import { describe, expect, it } from 'vitest';
import { Address, DriverPosition, OrderStatus } from '@quickbite/shared';
import {
  buildTracking,
  isPlausibleJump,
  isStale,
  isTrackable,
  resolveDestination,
  resolveOrigin,
} from '../src/utils/trip';
import { PUNE_ADDRESS, RESTAURANT, makeOrder } from './helpers';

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

describe('resolveDestination', () => {
  it('uses the address coordinates when it has them', () => {
    const point = resolveDestination(PUNE_ADDRESS);
    expect(point).toMatchObject({ lat: 18.53, lng: 73.86, approximate: false });
  });

  it('falls back to the city centre, and says the point is approximate', () => {
    const noCoords: Address = { street: '12 MG Road', city: 'Pune', pincode: '411001' };
    const point = resolveDestination(noCoords);
    // Pune's centre from the shared city table, not the address itself.
    expect(point).toMatchObject({ lat: 18.5204, lng: 73.8567, approximate: true });
  });

  it('matches the city case- and whitespace-insensitively, like the order check', () => {
    expect(resolveDestination({ street: 'x', city: '  PUNE ', pincode: '1' })?.approximate).toBe(true);
  });

  it('gives up rather than guessing when the city is unknown', () => {
    expect(resolveDestination({ street: 'x', city: 'Atlantis', pincode: '1' })).toBeNull();
  });

  it('ignores coordinates that cannot be real', () => {
    const bad = resolveDestination({ street: 'x', city: 'Pune', pincode: '1', lat: 999, lng: 0 });
    // Falls through to the city centre instead of pinning the North Pole.
    expect(bad?.approximate).toBe(true);
  });

  it('keeps the street as the marker label', () => {
    expect(resolveDestination(PUNE_ADDRESS)?.label).toBe('12 MG Road');
  });
});

describe('resolveOrigin', () => {
  it('uses the restaurant coordinates when it has them', () => {
    expect(resolveOrigin(RESTAURANT)).toMatchObject({ lat: 18.51, lng: 73.84, approximate: false });
  });

  it('falls back to the restaurant city centre', () => {
    const point = resolveOrigin({ name: 'Seeded Kitchen', city: 'Mumbai', lat: null, lng: null });
    expect(point).toMatchObject({ lat: 19.076, lng: 72.8777, approximate: true });
  });

  it('returns nothing when restaurant-service could not be reached', () => {
    expect(resolveOrigin(null)).toBeNull();
  });

  it('gives up rather than guessing when the restaurant city is unknown', () => {
    expect(resolveOrigin({ name: 'Nowhere Diner', city: 'Atlantis', lat: null, lng: null })).toBeNull();
  });

  it('gives up when the restaurant has no city at all', () => {
    expect(resolveOrigin({ name: 'Nowhere Diner', city: '', lat: null, lng: null })).toBeNull();
  });
});

describe('isStale', () => {
  const now = Date.UTC(2026, 0, 1, 12, 0, 0);
  const fix = (recordedAt: string): DriverPosition => ({
    lat: 18.52,
    lng: 73.85,
    heading: null,
    speedKph: null,
    accuracyM: null,
    source: 'gps',
    recordedAt,
  });

  it('accepts a fresh fix', () => {
    expect(isStale(fix(new Date(now - 10_000).toISOString()), now)).toBe(false);
  });

  it('rejects one past the stale window', () => {
    expect(isStale(fix(new Date(now - 10 * 60_000).toISOString()), now)).toBe(true);
  });

  it('treats an unparseable timestamp as stale - the worst case is showing it as current', () => {
    expect(isStale(fix('not-a-date'), now)).toBe(true);
  });
});

describe('isTrackable', () => {
  it('is true only while a driver is carrying the order', () => {
    expect(isTrackable(OrderStatus.PICKED_UP)).toBe(true);
  });

  it.each([
    OrderStatus.PENDING,
    OrderStatus.CONFIRMED,
    OrderStatus.PREPARING,
    OrderStatus.READY,
    OrderStatus.DELIVERED,
    OrderStatus.CANCELLED,
  ])('is false for %s', (status) => {
    expect(isTrackable(status)).toBe(false);
  });
});

describe('buildTracking', () => {
  const base = { order: makeOrder(), restaurant: RESTAURANT, trail: [], simulated: false };

  it('routes from the driver once there is a fix', () => {
    const tracking = buildTracking({ ...base, position: position({ lat: 18.525, lng: 73.855 }) });
    expect(tracking.route?.points[0].lat).toBeCloseTo(18.525, 3);
  });

  it('routes from the restaurant before the driver has reported anything', () => {
    const tracking = buildTracking({ ...base, position: null });
    expect(tracking.route?.points[0].lat).toBeCloseTo(RESTAURANT.lat, 3);
    expect(tracking.driver).toBeNull();
  });

  it('gives an ETA only while the order is actually out for delivery', () => {
    const live = buildTracking({ ...base, position: position() });
    expect(live.etaMinutes).not.toBeNull();

    const inKitchen = buildTracking({
      ...base,
      order: makeOrder({ status: OrderStatus.PREPARING }),
      position: null,
    });
    // The route is still drawn as a preview, but an ETA would be a claim about
    // a journey that has not begun.
    expect(inKitchen.route).not.toBeNull();
    expect(inKitchen.etaMinutes).toBeNull();
  });

  it('flags a fix older than the stale window', () => {
    const old = position({ recordedAt: new Date(Date.now() - 10 * 60_000).toISOString() });
    expect(buildTracking({ ...base, position: old }).stale).toBe(true);
  });

  it('does not flag a fresh fix', () => {
    expect(buildTracking({ ...base, position: position() }).stale).toBe(false);
  });

  it('is not stale when there is no fix at all - there is nothing to be stale', () => {
    expect(buildTracking({ ...base, position: null }).stale).toBe(false);
  });

  it('reports no route when neither end has coordinates', () => {
    const tracking = buildTracking({
      ...base,
      order: makeOrder({ delivery_address: { street: 'x', city: 'Atlantis', pincode: '1' } }),
      restaurant: null,
      position: null,
    });
    expect(tracking.route).toBeNull();
    expect(tracking.destination).toBeNull();
    expect(tracking.origin).toBeNull();
    expect(tracking.distanceRemainingKm).toBeNull();
  });

  it('passes the simulated flag through, so the UI can label it', () => {
    expect(buildTracking({ ...base, position: position(), simulated: true }).simulated).toBe(true);
  });
});

describe('isPlausibleJump', () => {
  const now = Date.UTC(2026, 0, 1, 12, 0, 0);
  const tenSecondsAgo = position({ recordedAt: new Date(now - 10_000).toISOString() });

  it('accepts the first fix, with nothing to compare against', () => {
    expect(isPlausibleJump(null, { lat: 18.52, lng: 73.85 }, now)).toBe(true);
  });

  it('accepts a normal city-speed move', () => {
    // ~55 m in 10 s is about 20 km/h.
    expect(isPlausibleJump(tenSecondsAgo, { lat: 18.5205, lng: 73.85 }, now)).toBe(true);
  });

  it('rejects a jump no vehicle could make', () => {
    // Pune to Mumbai in ten seconds.
    expect(isPlausibleJump(tenSecondsAgo, { lat: 19.076, lng: 72.8777 }, now)).toBe(false);
  });

  it('accepts any jump away from a simulated fix', () => {
    const simulated = position({ source: 'simulated', recordedAt: new Date(now - 10_000).toISOString() });
    expect(isPlausibleJump(simulated, { lat: 19.076, lng: 72.8777 }, now)).toBe(true);
  });

  it('allows the same jump over a long enough gap', () => {
    const twoHoursAgo = position({ recordedAt: new Date(now - 2 * 3_600_000).toISOString() });
    expect(isPlausibleJump(twoHoursAgo, { lat: 19.076, lng: 72.8777 }, now)).toBe(true);
  });

  it('accepts a fix with no measurable gap rather than dividing by zero', () => {
    const sameInstant = position({ recordedAt: new Date(now).toISOString() });
    expect(isPlausibleJump(sameInstant, { lat: 19.076, lng: 72.8777 }, now)).toBe(true);
  });

  it('accepts when the stored fix has an unparseable timestamp', () => {
    const corrupt = position({ recordedAt: 'not-a-date' });
    expect(isPlausibleJump(corrupt, { lat: 18.52, lng: 73.85 }, now)).toBe(true);
  });
});
