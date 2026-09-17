import { describe, it, expect } from 'vitest';
import { haversineKm, matchCity, sameCity, DELIVERY_RADIUS_KM } from '../src/utils/geo';
import { City } from '../src/types';

const city = (name: string, lat: number | null, lng: number | null): City => ({
  key: name.toLowerCase(),
  name,
  restaurantCount: 5,
  openCount: 5,
  lat,
  lng,
});

const PUNE = city('Pune', 18.5204, 73.8567);
const MUMBAI = city('Mumbai', 19.076, 72.8777);
const DELHI = city('Delhi', 28.6139, 77.209);
const CITIES = [PUNE, MUMBAI, DELHI];

describe('haversineKm', () => {
  it('is zero for the same point', () => {
    expect(haversineKm(18.52, 73.85, 18.52, 73.85)).toBe(0);
  });

  // Straight-line distances, checked against published figures.
  it('measures Pune to Mumbai at about 120 km', () => {
    expect(haversineKm(PUNE.lat!, PUNE.lng!, MUMBAI.lat!, MUMBAI.lng!)).toBeCloseTo(120, -1);
  });

  it('measures Mumbai to Delhi at about 1150 km', () => {
    const km = haversineKm(MUMBAI.lat!, MUMBAI.lng!, DELHI.lat!, DELHI.lng!);
    expect(km).toBeGreaterThan(1100);
    expect(km).toBeLessThan(1200);
  });

  it('is symmetric', () => {
    expect(haversineKm(18.5, 73.8, 28.6, 77.2)).toBeCloseTo(haversineKm(28.6, 77.2, 18.5, 73.8), 9);
  });
});

describe('matchCity', () => {
  it('places someone in central Pune in Pune', () => {
    expect(matchCity(CITIES, 18.53, 73.85)).toMatchObject({ kind: 'inside', city: { name: 'Pune' } });
  });

  // Hinjewadi is a Pune suburb roughly 17 km from the centre.
  it('counts a suburb as the city', () => {
    const match = matchCity(CITIES, 18.5913, 73.7389);
    expect(match).toMatchObject({ kind: 'inside', city: { name: 'Pune' } });
  });

  // Lonavala sits between Pune and Mumbai, beyond both delivery areas.
  it('reports someone between cities as outside, naming the nearest', () => {
    const match = matchCity(CITIES, 18.7546, 73.4062);
    expect(match.kind).toBe('outside');
    if (match.kind === 'outside') {
      expect(match.nearest.name).toBe('Pune');
      expect(match.distanceKm).toBeGreaterThan(DELIVERY_RADIUS_KM);
    }
  });

  it('picks the closer of two cities', () => {
    // Thane, next to Mumbai.
    expect(matchCity(CITIES, 19.2183, 72.9781)).toMatchObject({ kind: 'inside', city: { name: 'Mumbai' } });
  });

  it('skips cities without coordinates', () => {
    const unknown = city('Atlantis', null, null);
    expect(matchCity([unknown, PUNE], 18.52, 73.85)).toMatchObject({ kind: 'inside', city: { name: 'Pune' } });
  });

  it('reports no match when no city has coordinates', () => {
    expect(matchCity([city('Atlantis', null, null)], 18.52, 73.85)).toEqual({ kind: 'none' });
  });

  it('honours a custom radius', () => {
    expect(matchCity(CITIES, 18.5913, 73.7389, 5).kind).toBe('outside');
  });
});

describe('sameCity', () => {
  it.each([
    ['Pune', 'pune'],
    [' Pune', 'PUNE '],
  ])('treats %j and %j as the same city', (a, b) => {
    expect(sameCity(a, b)).toBe(true);
  });

  it.each([
    ['Pune', 'Mumbai'],
    ['Pune', null],
    [null, null],
    ['', ''],
  ])('treats %j and %j as different', (a, b) => {
    expect(sameCity(a, b)).toBe(false);
  });
});
