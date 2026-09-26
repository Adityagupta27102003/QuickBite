import { describe, expect, it } from 'vitest';
import { bearing, distanceKm, interpolate, isValidLatLng } from '@quickbite/shared';
import { buildRoute, estimateEtaMinutes, estimateRoadKm, PROVIDER } from '../src/routing/straightLineRouter';

const PUNE = { lat: 18.5204, lng: 73.8567 };
const MUMBAI = { lat: 19.076, lng: 72.8777 };
/** About 1.1 km north of Pune centre. */
const NEAR_PUNE = { lat: 18.5304, lng: 73.8567 };

describe('geo primitives', () => {
  it('measures a known distance', () => {
    // Pune to Mumbai is ~120 km great-circle.
    expect(distanceKm(PUNE, MUMBAI)).toBeGreaterThan(115);
    expect(distanceKm(PUNE, MUMBAI)).toBeLessThan(125);
  });

  it('measures zero between identical points', () => {
    expect(distanceKm(PUNE, PUNE)).toBe(0);
  });

  it('is symmetric', () => {
    expect(distanceKm(PUNE, MUMBAI)).toBeCloseTo(distanceKm(MUMBAI, PUNE), 6);
  });

  describe('interpolate', () => {
    it('returns the endpoints at 0 and 1', () => {
      expect(interpolate(PUNE, MUMBAI, 0).lat).toBeCloseTo(PUNE.lat, 4);
      expect(interpolate(PUNE, MUMBAI, 1).lat).toBeCloseTo(MUMBAI.lat, 4);
      expect(interpolate(PUNE, MUMBAI, 1).lng).toBeCloseTo(MUMBAI.lng, 4);
    });

    it('puts the halfway point roughly equidistant from both ends', () => {
      const mid = interpolate(PUNE, MUMBAI, 0.5);
      expect(distanceKm(PUNE, mid)).toBeCloseTo(distanceKm(mid, MUMBAI), 1);
    });

    it('clamps a fraction outside 0..1 instead of overshooting', () => {
      expect(interpolate(PUNE, MUMBAI, -5)).toEqual(interpolate(PUNE, MUMBAI, 0));
      expect(interpolate(PUNE, MUMBAI, 99).lat).toBeCloseTo(MUMBAI.lat, 4);
    });

    it('handles coincident points, which have no bearing to travel along', () => {
      expect(interpolate(PUNE, PUNE, 0.5)).toEqual(PUNE);
    });
  });

  describe('bearing', () => {
    it('reads north as 0 and east as 90', () => {
      expect(bearing({ lat: 0, lng: 0 }, { lat: 1, lng: 0 })).toBeCloseTo(0, 1);
      expect(bearing({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })).toBeCloseTo(90, 1);
    });

    it('always reports a positive compass bearing', () => {
      // Due west is 270, not -90.
      expect(bearing({ lat: 0, lng: 0 }, { lat: 0, lng: -1 })).toBeCloseTo(270, 1);
    });
  });

  describe('isValidLatLng', () => {
    it('accepts real coordinates and the origin', () => {
      expect(isValidLatLng(18.5, 73.8)).toBe(true);
      expect(isValidLatLng(0, 0)).toBe(true);
    });

    it('rejects out-of-range values', () => {
      expect(isValidLatLng(91, 0)).toBe(false);
      expect(isValidLatLng(0, 181)).toBe(false);
      expect(isValidLatLng(-91, 0)).toBe(false);
    });

    it('rejects what a missing column or a hostile client sends', () => {
      expect(isValidLatLng(null, null)).toBe(false);
      expect(isValidLatLng(undefined, undefined)).toBe(false);
      expect(isValidLatLng('18.5', '73.8')).toBe(false);
      expect(isValidLatLng(NaN, 0)).toBe(false);
      expect(isValidLatLng(Infinity, 0)).toBe(false);
    });
  });
});

describe('straight-line router', () => {
  it('names itself, so the UI can say the route is not a road route', () => {
    expect(buildRoute(PUNE, MUMBAI).provider).toBe(PROVIDER);
    expect(PROVIDER).toBe('straight-line');
  });

  it('estimates road distance as longer than the straight line, never shorter', () => {
    const straight = distanceKm(PUNE, MUMBAI);
    expect(estimateRoadKm(PUNE, MUMBAI)).toBeGreaterThan(straight);
  });

  it('returns a polyline that starts at the origin and ends at the destination', () => {
    const route = buildRoute(PUNE, MUMBAI);
    expect(route.points.length).toBeGreaterThan(2);
    expect(route.points[0].lat).toBeCloseTo(PUNE.lat, 4);
    expect(route.points[route.points.length - 1].lat).toBeCloseTo(MUMBAI.lat, 4);
  });

  describe('ETA', () => {
    it('is longer for a longer trip', () => {
      expect(estimateEtaMinutes(PUNE, MUMBAI)).toBeGreaterThan(estimateEtaMinutes(PUNE, NEAR_PUNE));
    });

    it('is zero inside the arrival radius, rather than counting down forever', () => {
      // ~11 m away: the courier is at the door.
      expect(estimateEtaMinutes(PUNE, { lat: 18.5205, lng: 73.8567 })).toBe(0);
    });

    it('never reports a sub-minute trip as zero, which would read as overdue', () => {
      // ~330 m: outside the arrival radius but well under a minute at 20 km/h.
      expect(estimateEtaMinutes(PUNE, { lat: 18.5234, lng: 73.8567 })).toBe(1);
    });

    it('is a whole number of minutes', () => {
      expect(Number.isInteger(estimateEtaMinutes(PUNE, MUMBAI))).toBe(true);
    });
  });
});
