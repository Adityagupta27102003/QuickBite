import { Request, Response, NextFunction } from 'express';
import { createHash, timingSafeEqual } from 'crypto';
import { errorResponse } from '@quickbite/shared';

export const INTERNAL_TOKEN_HEADER = 'x-internal-token';

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

/**
 * Guards /internal/* - routes other services call, never browsers. The gateway
 * does not proxy /internal at all; this is the second lock, for anything that
 * can reach the service's port directly. Both sides are hashed first so the
 * comparison is constant-time regardless of what length was sent.
 */
export function requireInternalToken(req: Request, res: Response, next: NextFunction) {
  const expected = process.env.INTERNAL_API_TOKEN;
  const sent = req.header(INTERNAL_TOKEN_HEADER);
  if (!expected || !sent || !timingSafeEqual(digest(sent), digest(expected))) {
    return res.status(401).json(errorResponse('Unauthorized'));
  }
  next();
}
