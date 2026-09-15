import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Response } from 'express';
import { UserRole } from '@quickbite/shared';

vi.mock('../src/config/db', () => ({ query: vi.fn(), getClient: vi.fn(), default: {} }));

const { query, getClient } = await import('../src/config/db');
const { addAddress, getAddresses, deleteAddress, setDefaultAddress, updateProfile, getProfile } = await import(
  '../src/controllers/user.controller'
);

const USER = { userId: 'user-1', email: 'a@test.com', role: UserRole.CUSTOMER };
const OTHER_USER = { userId: 'user-2', email: 'b@test.com', role: UserRole.CUSTOMER };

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

function mockRequest(options: {
  body?: unknown;
  params?: Record<string, string>;
  user?: typeof USER;
}) {
  return {
    body: options.body ?? {},
    params: options.params ?? {},
    query: {},
    user: options.user ?? USER,
  } as any;
}

const VALID_ADDRESS = { street: '1 Main St', city: 'Pune', pincode: '411001' };

beforeEach(() => vi.clearAllMocks());

describe('addAddress', () => {
  beforeEach(() => {
    vi.mocked(query).mockResolvedValue([{ id: 'addr-1' }] as never);
  });

  it('creates an address and returns its id', async () => {
    const req = mockRequest({ body: VALID_ADDRESS });
    const { res, status, body } = mockResponse();

    await addAddress(req, res);

    expect(status()).toBe(201);
    expect(body().data.id).toBe('addr-1');
  });

  // Client-supplied user ids would let one account write into another's book.
  it('stores it against the authenticated user, not anything in the body', async () => {
    const req = mockRequest({ body: { ...VALID_ADDRESS, user_id: OTHER_USER.userId } });
    const { res } = mockResponse();

    await addAddress(req, res);

    const insert = vi.mocked(query).mock.calls.find(([text]) => String(text).includes('INSERT INTO addresses'));
    expect(insert?.[1]?.[0]).toBe(USER.userId);
    expect(insert?.[1]).not.toContain(OTHER_USER.userId);
  });

  it('defaults the label to home', async () => {
    const req = mockRequest({ body: VALID_ADDRESS });
    const { res } = mockResponse();

    await addAddress(req, res);

    const insert = vi.mocked(query).mock.calls.find(([text]) => String(text).includes('INSERT INTO addresses'));
    expect(insert?.[1]).toContain('home');
  });

  // Exactly one default per user: adding a new default has to clear the old one.
  it('clears the previous default when the new address is a default', async () => {
    const req = mockRequest({ body: { ...VALID_ADDRESS, is_default: true } });
    const { res } = mockResponse();

    await addAddress(req, res);

    const clear = vi.mocked(query).mock.calls.find(([text]) =>
      String(text).includes('SET is_default = false')
    );
    expect(clear).toBeDefined();
    expect(clear?.[1]).toEqual([USER.userId]);
  });

  it('does not touch other addresses when the new one is not a default', async () => {
    const req = mockRequest({ body: VALID_ADDRESS });
    const { res } = mockResponse();

    await addAddress(req, res);

    const clear = vi.mocked(query).mock.calls.find(([text]) =>
      String(text).includes('SET is_default = false')
    );
    expect(clear).toBeUndefined();
  });

  it.each([
    ['a missing street', { city: 'Pune', pincode: '411001' }],
    ['a missing city', { street: '1 Main St', pincode: '411001' }],
    ['a missing pincode', { street: '1 Main St', city: 'Pune' }],
    ['a non-string street', { street: 42, city: 'Pune', pincode: '411001' }],
    ['a non-numeric lat', { ...VALID_ADDRESS, lat: 'north' }],
  ])('400s on %s', async (_label, body) => {
    const req = mockRequest({ body });
    const { res, status } = mockResponse();

    await addAddress(req, res);

    expect(status()).toBe(400);
    expect(query).not.toHaveBeenCalled();
  });

  it('500s when the insert fails', async () => {
    vi.mocked(query).mockRejectedValue(new Error('db down'));
    const req = mockRequest({ body: VALID_ADDRESS });
    const { res, status } = mockResponse();

    await addAddress(req, res);

    expect(status()).toBe(500);
  });
});

describe('getAddresses', () => {
  it('only reads the caller’s own addresses', async () => {
    vi.mocked(query).mockResolvedValue([] as never);
    const req = mockRequest({ user: USER });
    const { res } = mockResponse();

    await getAddresses(req, res);

    expect(vi.mocked(query).mock.calls[0][1]).toEqual([USER.userId]);
    expect(String(vi.mocked(query).mock.calls[0][0])).toContain('WHERE user_id = $1');
  });

  // Checkout pre-selects the first row, so the default has to sort first.
  it('sorts the default address first', async () => {
    vi.mocked(query).mockResolvedValue([] as never);
    const req = mockRequest({});
    const { res } = mockResponse();

    await getAddresses(req, res);

    expect(String(vi.mocked(query).mock.calls[0][0])).toContain('ORDER BY is_default DESC');
  });

  it('returns an empty list for a user with no addresses', async () => {
    vi.mocked(query).mockResolvedValue([] as never);
    const req = mockRequest({});
    const { res, status, body } = mockResponse();

    await getAddresses(req, res);

    expect(status()).toBe(200);
    expect(body().data).toEqual([]);
  });
});

describe('deleteAddress', () => {
  it('deletes and confirms', async () => {
    vi.mocked(query).mockResolvedValue([{ id: 'addr-1' }] as never);
    const req = mockRequest({ params: { addressId: 'addr-1' } });
    const { res, status } = mockResponse();

    await deleteAddress(req, res);

    expect(status()).toBe(200);
  });

  // The DELETE is scoped by user_id, so another user's address id matches no
  // rows. The 404 also avoids confirming that the id exists at all.
  it('404s for an address belonging to another user', async () => {
    vi.mocked(query).mockResolvedValue([] as never);
    const req = mockRequest({ params: { addressId: 'addr-of-user-2' }, user: USER });
    const { res, status, body } = mockResponse();

    await deleteAddress(req, res);

    expect(status()).toBe(404);
    expect(body().error).toMatch(/not found/i);
  });

  it('scopes the DELETE by both id and user', async () => {
    vi.mocked(query).mockResolvedValue([{ id: 'addr-1' }] as never);
    const req = mockRequest({ params: { addressId: 'addr-1' } });
    const { res } = mockResponse();

    await deleteAddress(req, res);

    const [sql, params] = vi.mocked(query).mock.calls[0];
    expect(String(sql)).toContain('AND user_id = $2');
    expect(params).toEqual(['addr-1', USER.userId]);
  });

  it('404s for an id that does not exist', async () => {
    vi.mocked(query).mockResolvedValue([] as never);
    const req = mockRequest({ params: { addressId: 'nope' } });
    const { res, status } = mockResponse();

    await deleteAddress(req, res);

    expect(status()).toBe(404);
  });
});

describe('setDefaultAddress', () => {
  function arrangeClient(ownedRows: unknown[]) {
    const calls: string[] = [];
    const client = {
      query: vi.fn(async (text: string, _params?: unknown[]) => {
        calls.push(text.trim().split(/\s+/)[0].toUpperCase());
        if (text.includes('SELECT id FROM addresses')) return { rows: ownedRows };
        return { rows: [] };
      }),
      release: vi.fn(),
    };
    vi.mocked(getClient).mockResolvedValue(client as never);
    return { client, calls };
  }

  it('clears every default and sets the chosen one inside one transaction', async () => {
    const { calls } = arrangeClient([{ id: 'addr-1' }]);
    const req = mockRequest({ params: { addressId: 'addr-1' } });
    const { res, status } = mockResponse();

    await setDefaultAddress(req, res);

    expect(status()).toBe(200);
    expect(calls[0]).toBe('BEGIN');
    expect(calls.at(-1)).toBe('COMMIT');
    // Leaving the window between these two visible would show a user with no
    // default at all, or two.
    expect(calls.filter((c) => c === 'UPDATE')).toHaveLength(2);
  });

  it('404s and rolls back for an address the caller does not own', async () => {
    const { calls } = arrangeClient([]);
    const req = mockRequest({ params: { addressId: 'addr-of-user-2' } });
    const { res, status } = mockResponse();

    await setDefaultAddress(req, res);

    expect(status()).toBe(404);
    expect(calls).toContain('ROLLBACK');
    expect(calls).not.toContain('COMMIT');
  });

  it('checks ownership scoped to the authenticated user', async () => {
    const { client } = arrangeClient([{ id: 'addr-1' }]);
    const req = mockRequest({ params: { addressId: 'addr-1' } });
    const { res } = mockResponse();

    await setDefaultAddress(req, res);

    const check = client.query.mock.calls.find(([text]) =>
      String(text).includes('SELECT id FROM addresses')
    );
    expect(check?.[1]).toEqual(['addr-1', USER.userId]);
  });

  it('rolls back and 500s when an update fails midway', async () => {
    const calls: string[] = [];
    const client = {
      query: vi.fn(async (text: string) => {
        calls.push(text.trim().split(/\s+/)[0].toUpperCase());
        if (text.includes('SELECT id FROM addresses')) return { rows: [{ id: 'addr-1' }] };
        if (text.includes('SET is_default = true')) throw new Error('db died');
        return { rows: [] };
      }),
      release: vi.fn(),
    };
    vi.mocked(getClient).mockResolvedValue(client as never);

    const req = mockRequest({ params: { addressId: 'addr-1' } });
    const { res, status } = mockResponse();

    await setDefaultAddress(req, res);

    expect(status()).toBe(500);
    expect(calls).toContain('ROLLBACK');
  });

  it('always releases the connection', async () => {
    const { client } = arrangeClient([]);
    const req = mockRequest({ params: { addressId: 'addr-1' } });
    const { res } = mockResponse();

    await setDefaultAddress(req, res);

    expect(client.release).toHaveBeenCalled();
  });
});

describe('updateProfile', () => {
  beforeEach(() => vi.mocked(query).mockResolvedValue([] as never));

  it('updates the name and phone', async () => {
    const req = mockRequest({ body: { name: 'New Name', phone: '+919876543210' } });
    const { res, status } = mockResponse();

    await updateProfile(req, res);

    expect(status()).toBe(200);
    expect(vi.mocked(query).mock.calls[0][1]).toEqual(['New Name', '+919876543210', USER.userId]);
  });

  // COALESCE means an omitted field keeps its stored value instead of nulling it.
  it('leaves an omitted field untouched by passing null', async () => {
    const req = mockRequest({ body: { name: 'Only Name' } });
    const { res } = mockResponse();

    await updateProfile(req, res);

    const [sql, params] = vi.mocked(query).mock.calls[0];
    expect(String(sql)).toContain('COALESCE');
    expect(params).toEqual(['Only Name', null, USER.userId]);
  });

  it('only ever updates the caller’s own row', async () => {
    const req = mockRequest({ body: { name: 'New Name', id: OTHER_USER.userId } });
    const { res } = mockResponse();

    await updateProfile(req, res);

    const [sql, params] = vi.mocked(query).mock.calls[0];
    expect(String(sql)).toContain('WHERE id = $3');
    expect(params?.[2]).toBe(USER.userId);
  });

  it.each([
    ['a one-character name', { name: 'x' }],
    ['an empty name', { name: '' }],
    ['a name past 100 characters', { name: 'x'.repeat(101) }],
    ['a non-string name', { name: 42 }],
  ])('400s on %s', async (_label, body) => {
    const req = mockRequest({ body });
    const { res, status } = mockResponse();

    await updateProfile(req, res);

    expect(status()).toBe(400);
    expect(query).not.toHaveBeenCalled();
  });

  // Not an error: the endpoint is a no-op patch, not a required-field form.
  it('accepts an empty body', async () => {
    const req = mockRequest({ body: {} });
    const { res, status } = mockResponse();

    await updateProfile(req, res);

    expect(status()).toBe(200);
  });
});

describe('getProfile', () => {
  it('returns the signed-in user without the password hash', async () => {
    vi.mocked(query).mockResolvedValue([
      { id: USER.userId, name: 'A', email: 'a@test.com', phone: null, role: 'customer', created_at: 'x' },
    ] as never);
    const req = mockRequest({});
    const { res, status, body } = mockResponse();

    await getProfile(req, res);

    expect(status()).toBe(200);
    expect(body().data.id).toBe(USER.userId);
    // The SELECT lists columns explicitly rather than using *, so the hash
    // cannot leak into an API response by accident.
    expect(String(vi.mocked(query).mock.calls[0][0])).not.toContain('password');
    expect(body().data).not.toHaveProperty('password_hash');
  });

  it('scopes the lookup to the caller', async () => {
    vi.mocked(query).mockResolvedValue([{ id: USER.userId }] as never);
    const req = mockRequest({});
    const { res } = mockResponse();

    await getProfile(req, res);

    expect(vi.mocked(query).mock.calls[0][1]).toEqual([USER.userId]);
  });

  // The token verified but the row is gone - a deleted account holding a still-valid token.
  it('404s when the user row no longer exists', async () => {
    vi.mocked(query).mockResolvedValue([] as never);
    const req = mockRequest({});
    const { res, status } = mockResponse();

    await getProfile(req, res);

    expect(status()).toBe(404);
  });

  it('500s when the query fails', async () => {
    vi.mocked(query).mockRejectedValue(new Error('db down'));
    const req = mockRequest({});
    const { res, status } = mockResponse();

    await getProfile(req, res);

    expect(status()).toBe(500);
  });
});
