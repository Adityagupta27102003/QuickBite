import { describe, it, expect } from 'vitest';
import { cityKey, cityMatcher, coordinatesFor, escapeRegex, CITY_COORDINATES } from '../src/utils/cities';

describe('cityMatcher', () => {
  it.each(['Pune', 'pune', 'PUNE', '  Pune  '])('matches %j against Pune', (input) => {
    expect(cityMatcher(input).test('Pune')).toBe(true);
  });

  it('tolerates stray whitespace in the stored value', () => {
    expect(cityMatcher('Pune').test(' Pune ')).toBe(true);
  });

  it.each(['Punecity', 'New Pune', 'Mumbai'])('does not match the different city %j', (stored) => {
    expect(cityMatcher('Pune').test(stored)).toBe(false);
  });

  // The filter used to interpolate raw input into a RegExp. These inputs would
  // then have matched every city, or taken exponential time to evaluate.
  it.each(['.*', '.+', 'P.ne', '[A-Z]une', 'Pune|Mumbai', '(a+)+$', '^', String.raw`\w+`])(
    'treats %j literally rather than as a pattern',
    (hostile) => {
      const matcher = cityMatcher(hostile);
      for (const city of ['Pune', 'Mumbai', 'Delhi', '']) {
        expect(matcher.test(city)).toBe(false);
      }
    }
  );

  it('still matches a city whose name contains regex metacharacters', () => {
    expect(cityMatcher('St. Petersburg (Old)').test('st. petersburg (old)')).toBe(true);
  });

  it('evaluates a catastrophic-backtracking pattern instantly', () => {
    const matcher = cityMatcher('(a+)+$');
    const started = Date.now();
    matcher.test('a'.repeat(40) + '!');
    expect(Date.now() - started).toBeLessThan(50);
  });
});

describe('escapeRegex', () => {
  it('escapes every metacharacter', () => {
    // Every character escapeRegex handles, ending with a single backslash.
    const special = '.*+?^$' + '{}()|[]' + '\\';
    expect(special).toHaveLength(14);
    expect(new RegExp(`^${escapeRegex(special)}$`).test(special)).toBe(true);
  });
});

describe('coordinates', () => {
  it('looks cities up case-insensitively', () => {
    expect(coordinatesFor(' PUNE ')).toEqual(CITY_COORDINATES.pune);
  });

  it('returns null for a city it does not know', () => {
    expect(coordinatesFor('Atlantis')).toBeNull();
  });

  it('has plausible Indian coordinates for every city', () => {
    for (const [name, { lat, lng }] of Object.entries(CITY_COORDINATES)) {
      expect(lat, name).toBeGreaterThan(6);
      expect(lat, name).toBeLessThan(37);
      expect(lng, name).toBeGreaterThan(68);
      expect(lng, name).toBeLessThan(98);
    }
  });

  it('keys cities the same way orders compare them', () => {
    expect(cityKey('  Mumbai ')).toBe('mumbai');
  });
});
