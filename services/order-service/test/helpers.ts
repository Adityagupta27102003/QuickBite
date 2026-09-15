import { vi } from 'vitest';
import type { Response } from 'express';
import { UserRole, JwtPayload } from '@quickbite/shared';

/**
 * Controllers are called directly with fake req/res objects rather than through
 * supertest. They contain the logic worth testing - authorization, validation,
 * price computation - and driving them directly keeps the tests free of an HTTP
 * server and of index.ts, which opens real connections on import.
 */

export interface CapturedResponse {
  res: Response;
  /** HTTP status actually sent; 200 when the controller never set one. */
  status: () => number;
  /** The JSON body the controller sent. */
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
  query?: Record<string, unknown>;
  user?: Partial<JwtPayload>;
}) {
  return {
    body: options.body ?? {},
    params: options.params ?? {},
    query: options.query ?? {},
    user: options.user
      ? { userId: 'user-1', email: 'u@test.com', role: UserRole.CUSTOMER, ...options.user }
      : undefined,
  } as any;
}

export const CUSTOMER: JwtPayload = {
  userId: 'customer-1',
  email: 'customer@test.com',
  role: UserRole.CUSTOMER,
};
export const OTHER_CUSTOMER: JwtPayload = {
  userId: 'customer-2',
  email: 'other@test.com',
  role: UserRole.CUSTOMER,
};
export const OWNER: JwtPayload = {
  userId: 'owner-1',
  email: 'owner@test.com',
  role: UserRole.RESTAURANT_OWNER,
};
export const DRIVER: JwtPayload = {
  userId: 'driver-1',
  email: 'driver@test.com',
  role: UserRole.DRIVER,
};

/**
 * A postgres error carrying a real SQL state code, so tests can drive the
 * branches that inspect `err.code` (23505 unique_violation, for instance).
 */
export function pgError(code: string, message = 'pg error'): Error & { code: string } {
  return Object.assign(new Error(message), { code });
}

/** A `pg` client whose BEGIN/COMMIT/ROLLBACK calls can be asserted on. */
export function mockPgClient(queryImpl?: (text: string, params?: unknown[]) => unknown) {
  const calls: string[] = [];
  const client = {
    query: vi.fn(async (text: string, params?: unknown[]) => {
      calls.push(text.trim().split(/\s+/)[0].toUpperCase());
      const result = queryImpl?.(text, params);
      return result ?? { rows: [] };
    }),
    release: vi.fn(),
  };
  return { client, calls };
}
