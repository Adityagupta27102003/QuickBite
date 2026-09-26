import { vi } from 'vitest';
import type { Response } from 'express';
import { Address, JwtPayload, OrderStatus, UserRole } from '@quickbite/shared';
import type { TrackedOrder } from '../src/clients/orderClient';

/**
 * Controllers are called directly with fake req/res objects rather than through
 * supertest, matching the other services: the logic worth testing is the
 * authorization and the coordinate handling, and driving them directly keeps
 * the tests free of an HTTP server and of index.ts, which opens real
 * connections on import.
 */

export interface CapturedResponse {
  res: Response;
  status: () => number;
  body: () => any;
}

export function mockResponse(): CapturedResponse {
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

export function mockRequest(options: {
  body?: unknown;
  params?: Record<string, string>;
  user?: JwtPayload;
  token?: string;
}) {
  return {
    body: options.body ?? {},
    params: options.params ?? {},
    headers: { authorization: `Bearer ${options.token ?? 'test-token'}` },
    user: options.user,
  } as any;
}

export const CUSTOMER: JwtPayload = {
  userId: 'customer-1',
  email: 'customer@test.com',
  role: UserRole.CUSTOMER,
};
export const DRIVER: JwtPayload = {
  userId: 'driver-1',
  email: 'driver@test.com',
  role: UserRole.DRIVER,
};
export const OTHER_DRIVER: JwtPayload = {
  userId: 'driver-2',
  email: 'other-driver@test.com',
  role: UserRole.DRIVER,
};

/** Pune, with coordinates, so distances in the tests are realistic. */
export const PUNE_ADDRESS: Address = {
  street: '12 MG Road',
  city: 'Pune',
  pincode: '411001',
  lat: 18.53,
  lng: 73.86,
};

export function makeOrder(overrides: Partial<TrackedOrder> = {}): TrackedOrder {
  return {
    id: 'order-1',
    user_id: CUSTOMER.userId,
    restaurant_id: 'restaurant-1',
    status: OrderStatus.PICKED_UP,
    driver_id: DRIVER.userId,
    delivery_address: PUNE_ADDRESS,
    ...overrides,
  };
}

export const RESTAURANT = {
  name: 'Smoke Kitchen',
  city: 'Pune',
  lat: 18.51,
  lng: 73.84,
};

/** A Redis double covering only the commands positionStore actually issues. */
export function mockRedis() {
  const strings = new Map<string, string>();
  const lists = new Map<string, string[]>();
  const sets = new Map<string, Set<string>>();

  const pipeline = () => {
    const ops: (() => void)[] = [];
    const chain: any = {
      setex: (k: string, _ttl: number, v: string) => (ops.push(() => strings.set(k, v)), chain),
      lpush: (k: string, v: string) => (
        ops.push(() => lists.set(k, [v, ...(lists.get(k) ?? [])])),
        chain
      ),
      ltrim: (k: string, start: number, stop: number) => (
        ops.push(() => lists.set(k, (lists.get(k) ?? []).slice(start, stop + 1))),
        chain
      ),
      expire: () => chain,
      del: (k: string) => (
        ops.push(() => {
          strings.delete(k);
          lists.delete(k);
        }),
        chain
      ),
      sadd: (k: string, v: string) => (
        ops.push(() => sets.set(k, (sets.get(k) ?? new Set()).add(v))),
        chain
      ),
      srem: (k: string, v: string) => (ops.push(() => sets.get(k)?.delete(v)), chain),
      incr: () => chain,
      exec: async () => {
        ops.forEach((op) => op());
        return [];
      },
    };
    return chain;
  };

  return {
    strings,
    lists,
    sets,
    pipeline: vi.fn(pipeline),
    get: vi.fn(async (k: string) => strings.get(k) ?? null),
    setex: vi.fn(async (k: string, _ttl: number, v: string) => {
      strings.set(k, v);
      return 'OK';
    }),
    lrange: vi.fn(async (k: string, start: number, stop: number) =>
      (lists.get(k) ?? []).slice(start, stop + 1)
    ),
    smembers: vi.fn(async (k: string) => Array.from(sets.get(k) ?? [])),
    srem: vi.fn(async (k: string, ...members: string[]) => {
      const set = sets.get(k);
      members.forEach((m) => set?.delete(m));
      return members.length;
    }),
    ping: vi.fn(async () => 'PONG'),
  };
}
