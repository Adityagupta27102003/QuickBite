import { describe, expect, it } from 'vitest';
import { DeliveryTracking, DriverPosition, OrderStatus } from '@quickbite/shared';
import {
  describeProgress,
  formatAge,
  formatDistance,
  formatEta,
  hasApproximatePoint,
  pointsToFit,
  remainingLine,
} from '../src/utils/tracking';

const RESTAURANT = { lat: 18.51, lng: 73.84, label: 'Smoke Kitchen', approximate: false };
const HOME = { lat: 18.53, lng: 73.86, label: '12 MG Road', approximate: false };

function driver(overrides: Partial<DriverPosition> = {}): DriverPosition {
  return {
    lat: 18.52,
    lng: 73.85,
    heading: 45,
    speedKph: 20,
    accuracyM: 8,
    source: 'gps',
    recordedAt: new Date().toISOString(),
    ...overrides,
  };
}

function tracking(overrides: Partial<DeliveryTracking> = {}): DeliveryTracking {
  return {
    orderId: 'order-1',
    status: OrderStatus.PICKED_UP,
    trackable: true,
    origin: RESTAURANT,
    destination: HOME,
    route: { points: [RESTAURANT, HOME], distanceKm: 3.1, provider: 'straight-line' },
    driver: driver(),
    trail: [],
    stale: false,
    etaMinutes: 9,
    distanceRemainingKm: 2.4,
    simulated: false,
    ...overrides,
  };
}

describe('formatEta', () => {
  it('says nothing when there is no estimate', () => {
    expect(formatEta(null)).toBeNull();
  });

  it('says arriving now at zero, rather than "0 mins"', () => {
    expect(formatEta(0)).toBe('Arriving now');
  });

  it('never pluralises a single minute', () => {
    expect(formatEta(1)).toBe('1 min away');
  });

  it('reads naturally for the common case', () => {
    expect(formatEta(9)).toBe('9 mins away');
    expect(formatEta(59)).toBe('59 mins away');
  });

  it('switches to hours past an hour', () => {
    expect(formatEta(60)).toBe('1 hr away');
    expect(formatEta(75)).toBe('1 hr 15 min away');
    expect(formatEta(120)).toBe('2 hrs away');
  });

  it('treats a negative estimate as arriving, not as a countdown gone wrong', () => {
    expect(formatEta(-4)).toBe('Arriving now');
  });
});

describe('formatDistance', () => {
  it('says nothing without a distance', () => {
    expect(formatDistance(null)).toBeNull();
  });

  it('uses metres below a kilometre', () => {
    expect(formatDistance(0.4)).toBe('400 m');
    expect(formatDistance(0.05)).toBe('50 m');
  });

  it('uses one decimal kilometre above that', () => {
    expect(formatDistance(2.44)).toBe('2.4 km');
    expect(formatDistance(12)).toBe('12.0 km');
  });
});

describe('formatAge', () => {
  const now = Date.UTC(2026, 0, 1, 12, 0, 0);
  const ago = (seconds: number) => new Date(now - seconds * 1000).toISOString();

  it('calls a very recent fix "just now"', () => {
    expect(formatAge(ago(0), now)).toBe('just now');
    expect(formatAge(ago(9), now)).toBe('just now');
  });

  it('counts seconds under a minute', () => {
    expect(formatAge(ago(30), now)).toBe('30s ago');
  });

  it('counts minutes above that, without pluralising one', () => {
    expect(formatAge(ago(60), now)).toBe('1 min ago');
    expect(formatAge(ago(240), now)).toBe('4 min ago');
  });

  it('never reports a future timestamp as negative', () => {
    expect(formatAge(new Date(now + 5000).toISOString(), now)).toBe('just now');
  });
});

describe('describeProgress', () => {
  it('does not claim a delivery has started when it has not', () => {
    expect(describeProgress(tracking({ trackable: false, driver: null }))).toBe(
      'Your order is not out for delivery yet.'
    );
  });

  it('says so plainly when the driver has not shared a location', () => {
    expect(describeProgress(tracking({ driver: null }))).toContain('has not shared their location');
  });

  it('reports a stale fix as the last known one, not as where they are', () => {
    const line = describeProgress(tracking({ stale: true, driver: driver({ recordedAt: new Date(Date.now() - 300_000).toISOString() }) }));
    expect(line).toContain('Last seen');
    expect(line).not.toContain('away');
  });

  it('gives the ETA when there is a fresh fix', () => {
    expect(describeProgress(tracking())).toBe('Your delivery partner is 9 mins away.');
  });

  it('falls back to a plain statement when there is no ETA', () => {
    expect(describeProgress(tracking({ etaMinutes: null }))).toBe('Your delivery partner is on the way.');
  });
});

describe('hasApproximatePoint', () => {
  it('is false when both ends are pinned exactly', () => {
    expect(hasApproximatePoint(tracking())).toBe(false);
  });

  it('is true when the destination is only a city centre', () => {
    expect(hasApproximatePoint(tracking({ destination: { ...HOME, approximate: true } }))).toBe(true);
  });

  it('is true when the restaurant is only a city centre', () => {
    expect(hasApproximatePoint(tracking({ origin: { ...RESTAURANT, approximate: true } }))).toBe(true);
  });

  it('is false when there are no points at all', () => {
    expect(hasApproximatePoint(tracking({ origin: null, destination: null }))).toBe(false);
  });
});

describe('remainingLine', () => {
  it('runs from the live driver to the destination, not from the stored route', () => {
    const line = remainingLine(tracking());
    expect(line).toHaveLength(2);
    expect(line[0]).toEqual({ lat: 18.52, lng: 73.85 });
    expect(line[1]).toEqual({ lat: HOME.lat, lng: HOME.lng });
  });

  it('falls back to the server route before a driver has reported', () => {
    expect(remainingLine(tracking({ driver: null }))).toEqual([RESTAURANT, HOME]);
  });

  it('draws nothing without a destination to draw to', () => {
    expect(remainingLine(tracking({ destination: null }))).toEqual([]);
  });

  it('draws nothing when there is neither a driver nor a route', () => {
    expect(remainingLine(tracking({ driver: null, route: null }))).toEqual([]);
  });
});

describe('pointsToFit', () => {
  it('includes all three points while a delivery is live', () => {
    expect(pointsToFit(tracking())).toHaveLength(3);
  });

  it('includes only what exists', () => {
    expect(pointsToFit(tracking({ driver: null, origin: null }))).toEqual([{ lat: HOME.lat, lng: HOME.lng }]);
  });

  it('is empty when nothing has coordinates', () => {
    expect(pointsToFit(tracking({ driver: null, origin: null, destination: null }))).toEqual([]);
  });
});
