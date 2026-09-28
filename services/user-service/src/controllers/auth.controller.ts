import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { query } from '../config/db';
import redis from '../config/redis';
import { successResponse, errorResponse, UserRole, JwtPayload } from '@quickbite/shared';

// ─── Validation Schemas ───────────────────────────────────────────

const RegisterSchema = z
  .object({
    name: z.string().min(2).max(100),
    email: z.string().email(),
    password: z.string().min(8),
    phone: z.string().trim().max(20).optional(),
    role: z.nativeEnum(UserRole).optional().default(UserRole.CUSTOMER),
  })
  // A customer waiting on a delivery is shown the driver's number, so a driver
  // without one would leave them with no way to reach whoever has their food.
  .refine((data) => data.role !== UserRole.DRIVER || !!data.phone, {
    message: 'Drivers need a phone number so customers can reach them',
    path: ['phone'],
  });

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string(),
});

// ─── Helpers ──────────────────────────────────────────────────────

function signTokens(payload: Omit<JwtPayload, 'iat' | 'exp'>) {
  const accessToken = jwt.sign(payload, process.env.JWT_SECRET!, {
    expiresIn: (process.env.JWT_EXPIRES_IN || '7d') as jwt.SignOptions['expiresIn'],
  });
  const refreshToken = jwt.sign(payload, process.env.JWT_REFRESH_SECRET!, {
    expiresIn: (process.env.JWT_REFRESH_EXPIRES_IN || '30d') as jwt.SignOptions['expiresIn'],
  });
  return { accessToken, refreshToken };
}

// ─── Controllers ──────────────────────────────────────────────────

export async function register(req: Request, res: Response) {
  try {
    const parsed = RegisterSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json(errorResponse(parsed.error.errors[0].message));
    }

    const { name, email, password, phone, role } = parsed.data;

    // Check duplicate email
    const existing = await query<{ id: string }>(
      'SELECT id FROM users WHERE email = $1',
      [email]
    );
    if (existing.length > 0) {
      return res.status(409).json(errorResponse('Email already registered'));
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const id = uuidv4();

    await query(
      `INSERT INTO users (id, name, email, password_hash, phone, role)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [id, name, email, passwordHash, phone ?? null, role]
    );

    const { accessToken, refreshToken } = signTokens({ userId: id, email, role });

    // Cache refresh token in Redis (key: refresh:<userId>)
    await redis.setex(`refresh:${id}`, 30 * 24 * 60 * 60, refreshToken);

    return res.status(201).json(
      successResponse({ accessToken, refreshToken, user: { id, name, email, role } }, 'Registered successfully')
    );
  } catch (err) {
    console.error('register error:', err);
    return res.status(500).json(errorResponse('Internal server error'));
  }
}

export async function login(req: Request, res: Response) {
  try {
    const parsed = LoginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json(errorResponse(parsed.error.errors[0].message));
    }

    const { email, password } = parsed.data;

    const users = await query<{
      id: string;
      name: string;
      email: string;
      password_hash: string;
      role: UserRole;
    }>('SELECT id, name, email, password_hash, role FROM users WHERE email = $1', [email]);

    if (users.length === 0) {
      return res.status(401).json(errorResponse('Invalid credentials'));
    }

    const user = users[0];
    const passwordMatch = await bcrypt.compare(password, user.password_hash);
    if (!passwordMatch) {
      return res.status(401).json(errorResponse('Invalid credentials'));
    }

    const { accessToken, refreshToken } = signTokens({
      userId: user.id,
      email: user.email,
      role: user.role,
    });

    await redis.setex(`refresh:${user.id}`, 30 * 24 * 60 * 60, refreshToken);

    return res.json(
      successResponse(
        {
          accessToken,
          refreshToken,
          user: { id: user.id, name: user.name, email: user.email, role: user.role },
        },
        'Login successful'
      )
    );
  } catch (err) {
    console.error('login error:', err);
    return res.status(500).json(errorResponse('Internal server error'));
  }
}

export async function refreshToken(req: Request, res: Response) {
  try {
    const { token } = req.body;
    if (!token) return res.status(400).json(errorResponse('Refresh token required'));

    const payload = jwt.verify(token, process.env.JWT_REFRESH_SECRET!) as JwtPayload;

    // Validate against Redis
    const stored = await redis.get(`refresh:${payload.userId}`);
    if (stored !== token) {
      return res.status(401).json(errorResponse('Invalid refresh token'));
    }

    const { accessToken, refreshToken: newRefreshToken } = signTokens({
      userId: payload.userId,
      email: payload.email,
      role: payload.role,
    });

    await redis.setex(`refresh:${payload.userId}`, 30 * 24 * 60 * 60, newRefreshToken);

    return res.json(successResponse({ accessToken, refreshToken: newRefreshToken }));
  } catch {
    return res.status(401).json(errorResponse('Invalid or expired refresh token'));
  }
}

export async function logout(req: Request, res: Response) {
  try {
    const userId = (req as Request & { user?: JwtPayload }).user?.userId;
    if (userId) await redis.del(`refresh:${userId}`);
    return res.json(successResponse(null, 'Logged out successfully'));
  } catch (err) {
    return res.status(500).json(errorResponse('Internal server error'));
  }
}
