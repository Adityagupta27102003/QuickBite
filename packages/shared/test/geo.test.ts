import { describe, expect, it } from 'vitest';
import {
  CITY_COORDINATES,
  bearing,
  cityKey,
  coordinatesFor,
  distanceKm,
  haversineKm,
  interpolate,
  isValidLatLng,
} from '../src/geo';

/**
 * These primitives back two features that fail in different ways: the city
 * restriction (a customer shown restaurants that cannot reach them) and live
 * delivery tracking (a courier marker in the wrong place). Both are silent
 * failures, so the maths is pinned down here rather than inferred from either
 * feature's tests.
 */

const PUNE = { lat: 18.5204, lng: 73.8567 };
const MUMBAI = { lat: 19.076, lng: 72.8777 };

describe('city table', () => {
  it('knows the cities the seeder uses', () => {
    for (const city of ['pune', 'mumbai', 'bangalore', 'delhi', 'hyderabad']) {
      expect(CITY_COORDINATES[city]).toBeDefined();
    }
  });

  it('gives Bengaluru and Bangalore the same point', () => {
    expect(coordinatesFor('Bengaluru')).toEqual(coordinatesFor('Bangalore'));
  });

  it('holds plausible coordinates for every entry', () => {
    for (const [name, point] of Object.entries(CITY_COORDINATES)) {
      expect(isValidLatLng(point.lat, point.lng), name).toBe(true);
    }
  });

  describe('cityKey', () => {
    it('ignores case and surrounding whitespace', () => {
      expect(cityKey('  PuNe ')).toBe('pune');
    });

    it('leaves an already-normalised name alone', () => {
      expect(cityKey('pune')).toBe('pune');
    });
  });

  describe('coordinatesFor', () => {
    it('looks a city up however it is written', () => {
      expect(coordinatesFor('  MUMBAI ')).toEqual({ lat: 19.076, lng: 72.8777 });
    });

    it('returns nothing for a city it does not know', () => {
      expect(coordinatesFor('Atlantis')).toBeNull();
    });

    it('returns nothing for an empty name', () => {
      expect(coordinatesFor('')).toBeNull();
    });

    // A city name equal to an Object.prototype key must not resolve to a
    // function through the prototype chain.
    it('is not fooled by a prototype key', () => {
      expect(coordinatesFor('constructor')).toBeNull();
      expect(coordinatesFor('toString')).toBeNull();
    });
  });
});

describe('haversineKm', () => {
  it('measures a known intercity distance', () => {
    expect(haversineKm(PUNE.lat, PUNE.lng, MUMBAI.lat, MUMBAI.lng)).toBeGreaterThan(115);
    expect(haversineKm(PUNE.lat, PUNE.lng, MUMBAI.lat, MUMBAI.lng)).toBeLessThan(125);
  });

  it('is zero between a point and itself', () => {
    expect(haversineKm(PUNE.lat, PUNE.lng, PUNE.lat, PUNE.lng)).toBe(0);
  });

  it('measures one degree of latitude as about 111 km', () => {
    expect(haversineKm(0, 0, 1, 0)).toBeCloseTo(111.19, 1);
  });

  it('handles antipodal points without exceeding half the circumference', () => {
    // The clamp inside guards against a floating-point sqrt slightly above 1.
    expect(haversineKm(0, 0, 0, 180)).toBeCloseTo(Math.PI * 6371, 0);
  });

  it('is symmetric', () => {
    expect(haversineKm(18, 73, 19, 72)).toBeCloseTo(haversineKm(19, 72, 18, 73), 9);
  });
});

describe('distanceKm', () => {
  it('agrees with haversineKm on the same pair', () => {
    expect(distanceKm(PUNE, MUMBAI)).toBeCloseTo(
      haversineKm(PUNE.lat, PUNE.lng, MUMBAI.lat, MUMBAI.lng),
      9
    );
  });
});

describe('interpolate', () => {
  it('returns the endpoints at 0 and 1', () => {
    expect(interpolate(PUNE, MUMBAI, 0).lat).toBeCloseTo(PUNE.lat, 4);
    expect(interpolate(PUNE, MUMBAI, 1).lat).toBeCloseTo(MUMBAI.lat, 4);
    expect(interpolate(PUNE, MUMBAI, 1).lng).toBeCloseTo(MUMBAI.lng, 4);
  });

  it('puts the midpoint equidistant from both ends', () => {
    const mid = interpolate(PUNE, MUMBAI, 0.5);
    expect(distanceKm(PUNE, mid)).toBeCloseTo(distanceKm(mid, MUMBAI), 1);
  });

  it('stays on the path rather than cutting a corner', () => {
    const mid = interpolate(PUNE, MUMBAI, 0.5);
    const viaMid = distanceKm(PUNE, mid) + distanceKm(mid, MUMBAI);
    expect(viaMid).toBeCloseTo(distanceKm(PUNE, MUMBAI), 1);
  });

  it('clamps a fraction outside 0..1 instead of overshooting', () => {
    expect(interpolate(PUNE, MUMBAI, -5)).toEqual(interpolate(PUNE, MUMBAI, 0));
    expect(interpolate(PUNE, MUMBAI, 99).lat).toBeCloseTo(MUMBAI.lat, 4);
  });

  it('handles coincident points, which have no bearing to travel along', () => {
    expect(interpolate(PUNE, PUNE, 0.5)).toEqual(PUNE);
  });

  it('interpolates across the equator', () => {
    const mid = interpolate({ lat: -10, lng: 0 }, { lat: 10, lng: 0 }, 0.5);
    expect(mid.lat).toBeCloseTo(0, 6);
  });
});

describe('bearing', () => {
  it('reads the cardinal directions correctly', () => {
    expect(bearing({ lat: 0, lng: 0 }, { lat: 1, lng: 0 })).toBeCloseTo(0, 1);
    expect(bearing({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })).toBeCloseTo(90, 1);
    expect(bearing({ lat: 1, lng: 0 }, { lat: 0, lng: 0 })).toBeCloseTo(180, 1);
    expect(bearing({ lat: 0, lng: 0 }, { lat: 0, lng: -1 })).toBeCloseTo(270, 1);
  });

  it('never returns a negative bearing, which would rotate a marker backwards', () => {
    for (const lng of [-1, -50, -179]) {
      expect(bearing({ lat: 0, lng: 0 }, { lat: 0, lng })).toBeGreaterThanOrEqual(0);
    }
  });

  it('stays within a full turn', () => {
    expect(bearing(PUNE, MUMBAI)).toBeLessThan(360);
  });
});

describe('isValidLatLng', () => {
  it('accepts real coordinates, including the origin and the extremes', () => {
    expect(isValidLatLng(18.5, 73.8)).toBe(true);
    expect(isValidLatLng(0, 0)).toBe(true);
    expect(isValidLatLng(90, 180)).toBe(true);
    expect(isValidLatLng(-90, -180)).toBe(true);
  });

  it('rejects values past the poles or the date line', () => {
    expect(isValidLatLng(91, 0)).toBe(false);
    expect(isValidLatLng(-91, 0)).toBe(false);
    expect(isValidLatLng(0, 181)).toBe(false);
    expect(isValidLatLng(0, -181)).toBe(false);
  });

  it('rejects what a null column or a hostile client sends', () => {
    expect(isValidLatLng(null, null)).toBe(false);
    expect(isValidLatLng(undefined, undefined)).toBe(false);
    expect(isValidLatLng('18.5', '73.8')).toBe(false);
    expect(isValidLatLng(NaN, 0)).toBe(false);
    expect(isValidLatLng(0, NaN)).toBe(false);
    expect(isValidLatLng(Infinity, 0)).toBe(false);
    expect(isValidLatLng({}, [])).toBe(false);
  });

  it('rejects a half-present pair', () => {
    expect(isValidLatLng(18.5, null)).toBe(false);
    expect(isValidLatLng(null, 73.8)).toBe(false);
  });
});
