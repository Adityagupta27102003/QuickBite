import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  requireEnv,
  requireSecret,
  secretFingerprint,
  assertSecrets,
  EnvError,
  MIN_SECRET_LENGTH,
} from '../src/env';

/**
 * These checks are the only thing standing between a copy-pasted .env.example
 * and an authentication bypass, so each rejection reason is pinned down
 * individually rather than assumed from one happy-path test.
 */

const STRONG = 'Zx7Qp2mN8vK4tR9wY3hB6cJ1fL5sD0aG2eU4iO7yT9rW1nM3kP5xV8zC6bH4jQ2d';

describe('requireSecret', () => {
  const saved = process.env.TEST_SECRET;

  beforeEach(() => {
    delete process.env.TEST_SECRET;
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.TEST_SECRET;
    else process.env.TEST_SECRET = saved;
  });

  it('accepts a strong random secret', () => {
    process.env.TEST_SECRET = STRONG;
    expect(requireSecret('TEST_SECRET')).toBe(STRONG);
  });

  it('rejects an unset secret', () => {
    expect(() => requireSecret('TEST_SECRET')).toThrow(EnvError);
    expect(() => requireSecret('TEST_SECRET')).toThrow(/is not set/);
  });

  it('rejects an empty or whitespace-only secret', () => {
    process.env.TEST_SECRET = '   ';
    expect(() => requireSecret('TEST_SECRET')).toThrow(/is not set/);
  });

  it('rejects a secret one character below the minimum', () => {
    process.env.TEST_SECRET = 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P'.slice(0, MIN_SECRET_LENGTH - 1);
    expect(() => requireSecret('TEST_SECRET')).toThrow(/at least 32/);
  });

  it('accepts a secret exactly at the minimum length', () => {
    const exact = 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5Pq';
    expect(exact).toHaveLength(MIN_SECRET_LENGTH);
    process.env.TEST_SECRET = exact;
    expect(requireSecret('TEST_SECRET')).toBe(exact);
  });

  // The values people actually leave in place. Each must be refused even
  // though all are long enough to pass the length check.
  it.each([
    'your-super-secret-jwt-key-change-in-production',
    'your-refresh-secret-change-in-production',
    'change-in-production-change-in-production',
    'changeme-changeme-changeme-changeme',
    'CHANGE_ME_CHANGE_ME_CHANGE_ME_CHANGE_ME',
    'my-secret-key-my-secret-key-my-secret',
    'xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx',
  ])('rejects the placeholder %s', (placeholder) => {
    expect(placeholder.length).toBeGreaterThanOrEqual(MIN_SECRET_LENGTH);
    process.env.TEST_SECRET = placeholder;
    expect(() => requireSecret('TEST_SECRET')).toThrow(/example value/);
  });

  it('rejects a long but low-entropy secret', () => {
    process.env.TEST_SECRET = 'a'.repeat(64);
    expect(() => requireSecret('TEST_SECRET')).toThrow(/too little variety/);
  });

  it('rejects a repeated short pattern', () => {
    process.env.TEST_SECRET = 'abcabcabcabcabcabcabcabcabcabcabcabc';
    expect(() => requireSecret('TEST_SECRET')).toThrow(/too little variety/);
  });

  it('trims surrounding whitespace rather than counting it toward length', () => {
    process.env.TEST_SECRET = `  ${STRONG}  `;
    expect(requireSecret('TEST_SECRET')).toBe(STRONG);
  });

  it('honours a custom minimum length', () => {
    process.env.TEST_SECRET = 'a1B2c3D4e5F6g7H8';
    expect(() => requireSecret('TEST_SECRET', 64)).toThrow(/at least 64/);
    expect(requireSecret('TEST_SECRET', 16)).toBeTruthy();
  });
});

describe('requireEnv', () => {
  afterEach(() => delete process.env.TEST_URL);

  it('returns a set value', () => {
    process.env.TEST_URL = 'http://localhost:3002';
    expect(requireEnv('TEST_URL')).toBe('http://localhost:3002');
  });

  it('throws with a pointer to .env.example when unset', () => {
    expect(() => requireEnv('TEST_URL')).toThrow(/\.env\.example/);
  });

  // Unlike secrets, ordinary config is not length- or content-checked.
  it('accepts a short value', () => {
    process.env.TEST_URL = '80';
    expect(requireEnv('TEST_URL')).toBe('80');
  });
});

describe('secretFingerprint', () => {
  it('is stable for the same input', () => {
    expect(secretFingerprint(STRONG)).toBe(secretFingerprint(STRONG));
  });

  it('differs for different inputs', () => {
    expect(secretFingerprint(STRONG)).not.toBe(secretFingerprint(`${STRONG}x`));
  });

  it('is short and hex, so it is safe to put in logs', () => {
    expect(secretFingerprint(STRONG)).toMatch(/^[0-9a-f]{8}$/);
  });

  // The whole point is that logging it cannot leak the secret.
  it('does not contain the secret', () => {
    expect(secretFingerprint(STRONG)).not.toContain(STRONG.slice(0, 8));
  });
});

describe('assertSecrets', () => {
  afterEach(() => {
    delete process.env.A_SECRET;
    delete process.env.B_SECRET;
  });

  it('passes when every secret is strong', () => {
    process.env.A_SECRET = STRONG;
    process.env.B_SECRET = STRONG.split('').reverse().join('');
    expect(() => assertSecrets(['A_SECRET', 'B_SECRET'])).not.toThrow();
  });

  // Reporting every problem at once means a misconfigured deployment can be
  // fixed in one pass instead of one restart per variable.
  it('reports all failures together', () => {
    process.env.A_SECRET = 'short';
    // B_SECRET left unset
    let message = '';
    try {
      assertSecrets(['A_SECRET', 'B_SECRET']);
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toContain('A_SECRET');
    expect(message).toContain('B_SECRET');
    expect(message).toContain('Refusing to start');
  });
});
