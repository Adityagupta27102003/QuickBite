import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Response } from 'express';
import { UserRole } from '@quickbite/shared';

vi.mock('../src/config/db', () => ({ query: vi.fn(), getClient: vi.fn(), default: {} }));
vi.mock('../src/config/redis', () => ({ default: { setex: vi.fn() } }));

const { query } = await import('../src/config/db');
const { getUserContact } = await import('../src/controllers/internal.controller');
const { requireInternalToken } = await import('../src/middleware/internal.middleware');
const { register } = await import('../src/controllers/auth.controller');
const { updateProfile } = await import('../src/controllers/user.controller');

function mockResponse() {
  let statusCode = 200;
  let payload: any;
  const res = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(data: unknown) {
      payload = data;
      return this;
    },
  } as unknown as Response;
  return { res, status: () => statusCode, body: () => payload };
}

const DRIVER_ID = '0b9f3f55-3a57-4f2b-8d8a-6f0c1d2e3f40';

beforeEach(() => {
  vi.clearAllMocks();
  process.env.INTERNAL_API_TOKEN = 'internal-token-for-tests-0123456789abcdef';
});

describe('requireInternalToken', () => {
  function call(token?: string) {
    const next = vi.fn();
    const { res, status } = mockResponse();
    const req = { header: (name: string) => (name === 'x-internal-token' ? token : undefined) } as any;
    requireInternalToken(req, res, next);
    return { next, status };
  }

  it('lets a caller with the shared token through', () => {
    const { next } = call(process.env.INTERNAL_API_TOKEN);
    expect(next).toHaveBeenCalled();
  });

  it('401s without a token', () => {
    const { next, status } = call(undefined);
    expect(next).not.toHaveBeenCalled();
    expect(status()).toBe(401);
  });

  it('401s with the wrong token, including one of a different length', () => {
    expect(call('wrong').status()).toBe(401);
    expect(call(process.env.INTERNAL_API_TOKEN + 'x').status()).toBe(401);
  });

  // A misconfigured service must fail closed, not accept an empty header.
  it('401s everything when the service has no token configured', () => {
    delete process.env.INTERNAL_API_TOKEN;
    expect(call('').status()).toBe(401);
    expect(call(undefined).status()).toBe(401);
  });
});

describe('getUserContact', () => {
  it('returns only the name and phone', async () => {
    vi.mocked(query).mockResolvedValue([{ name: 'Ravi', phone: '+91 98765 43210' }] as never);
    const { res, status, body } = mockResponse();

    await getUserContact({ params: { id: DRIVER_ID } } as any, res);

    expect(status()).toBe(200);
    expect(body().data).toEqual({ name: 'Ravi', phone: '+91 98765 43210' });
    expect(vi.mocked(query).mock.calls[0][0]).toMatch(/SELECT name, phone FROM users/);
  });

  it('reports a missing phone as null rather than an empty string', async () => {
    vi.mocked(query).mockResolvedValue([{ name: 'Ravi', phone: '' }] as never);
    const { res, body } = mockResponse();

    await getUserContact({ params: { id: DRIVER_ID } } as any, res);

    expect(body().data.phone).toBeNull();
  });

  it('404s for an unknown user', async () => {
    vi.mocked(query).mockResolvedValue([] as never);
    const { res, status } = mockResponse();
    await getUserContact({ params: { id: DRIVER_ID } } as any, res);
    expect(status()).toBe(404);
  });

  it('400s for an id that is not a uuid, without querying', async () => {
    const { res, status } = mockResponse();
    await getUserContact({ params: { id: '1 OR 1=1' } } as any, res);
    expect(status()).toBe(400);
    expect(query).not.toHaveBeenCalled();
  });
});

describe('drivers must have a phone number', () => {
  const base = { name: 'Ravi', email: 'ravi@test.com', password: 'password123', role: UserRole.DRIVER };

  it('refuses to register a driver without one', async () => {
    const { res, status, body } = mockResponse();
    await register({ body: base } as any, res);
    expect(status()).toBe(400);
    expect(body().error).toMatch(/phone number/);
    expect(query).not.toHaveBeenCalled();
  });

  it('refuses a phone that is only whitespace', async () => {
    const { res, status } = mockResponse();
    await register({ body: { ...base, phone: '   ' } } as any, res);
    expect(status()).toBe(400);
  });

  it('still lets a customer register without one', async () => {
    process.env.JWT_SECRET = 'jwt-secret-for-tests-0123456789abcdef';
    process.env.JWT_REFRESH_SECRET = 'jwt-refresh-secret-for-tests-0123456789';
    vi.mocked(query).mockResolvedValue([] as never);
    const { res, status } = mockResponse();
    await register({ body: { ...base, role: UserRole.CUSTOMER } } as any, res);
    expect(status()).toBe(201);
  });

  it('stops a driver from clearing their phone later', async () => {
    const { res, status } = mockResponse();
    await updateProfile(
      { body: { phone: '' }, user: { userId: DRIVER_ID, email: 'd@test.com', role: UserRole.DRIVER } } as any,
      res
    );
    expect(status()).toBe(400);
    expect(query).not.toHaveBeenCalled();
  });
});
