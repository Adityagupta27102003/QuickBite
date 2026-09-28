import { Response } from 'express';
import { z } from 'zod';
import { query, getClient } from '../config/db';
import { successResponse, errorResponse, UserRole } from '@quickbite/shared';
import { AuthRequest } from '../middleware/auth.middleware';

const UpdateProfileSchema = z.object({
  name: z.string().min(2).max(100).optional(),
  phone: z.string().trim().max(20).optional(),
});

const AddressSchema = z.object({
  label: z.string().optional().default('home'),
  street: z.string(),
  city: z.string(),
  state: z.string().optional(),
  pincode: z.string(),
  lat: z.number().optional(),
  lng: z.number().optional(),
  is_default: z.boolean().optional().default(false),
});

export async function getProfile(req: AuthRequest, res: Response) {
  try {
    const users = await query<{
      id: string; name: string; email: string; phone: string; role: string; created_at: string;
    }>('SELECT id, name, email, phone, role, created_at FROM users WHERE id = $1', [req.user!.userId]);

    if (users.length === 0) return res.status(404).json(errorResponse('User not found'));

    return res.json(successResponse(users[0]));
  } catch {
    return res.status(500).json(errorResponse('Internal server error'));
  }
}

export async function updateProfile(req: AuthRequest, res: Response) {
  try {
    const parsed = UpdateProfileSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json(errorResponse(parsed.error.errors[0].message));

    const { name, phone } = parsed.data;
    // Customers are shown the phone of the driver carrying their order.
    if (phone === '' && req.user!.role === UserRole.DRIVER) {
      return res.status(400).json(errorResponse('Drivers need a phone number so customers can reach them'));
    }
    await query(
      `UPDATE users SET name = COALESCE($1, name), phone = COALESCE($2, phone), updated_at = NOW()
       WHERE id = $3`,
      [name ?? null, phone ?? null, req.user!.userId]
    );

    return res.json(successResponse(null, 'Profile updated'));
  } catch {
    return res.status(500).json(errorResponse('Internal server error'));
  }
}

export async function addAddress(req: AuthRequest, res: Response) {
  try {
    const parsed = AddressSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json(errorResponse(parsed.error.errors[0].message));

    const { label, street, city, state, pincode, lat, lng, is_default } = parsed.data;

    if (is_default) {
      await query(
        'UPDATE addresses SET is_default = false WHERE user_id = $1',
        [req.user!.userId]
      );
    }

    const result = await query<{ id: string }>(
      `INSERT INTO addresses (user_id, label, street, city, state, pincode, lat, lng, is_default)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [req.user!.userId, label, street, city, state ?? null, pincode, lat ?? null, lng ?? null, is_default]
    );

    return res.status(201).json(successResponse({ id: result[0].id }, 'Address added'));
  } catch {
    return res.status(500).json(errorResponse('Internal server error'));
  }
}

export async function getAddresses(req: AuthRequest, res: Response) {
  try {
    const addresses = await query(
      'SELECT * FROM addresses WHERE user_id = $1 ORDER BY is_default DESC, created_at DESC',
      [req.user!.userId]
    );
    return res.json(successResponse(addresses));
  } catch {
    return res.status(500).json(errorResponse('Internal server error'));
  }
}

export async function deleteAddress(req: AuthRequest, res: Response) {
  try {
    const { addressId } = req.params;
    // Scoping the DELETE by user_id means another user's id simply matches
    // nothing, rather than needing a separate ownership lookup.
    const deleted = await query<{ id: string }>(
      'DELETE FROM addresses WHERE id = $1 AND user_id = $2 RETURNING id',
      [addressId, req.user!.userId]
    );
    if (deleted.length === 0) return res.status(404).json(errorResponse('Address not found'));

    return res.json(successResponse(null, 'Address removed'));
  } catch {
    return res.status(500).json(errorResponse('Internal server error'));
  }
}

export async function setDefaultAddress(req: AuthRequest, res: Response) {
  const client = await getClient();
  try {
    const { addressId } = req.params;

    await client.query('BEGIN');
    const owned = await client.query<{ id: string }>(
      'SELECT id FROM addresses WHERE id = $1 AND user_id = $2',
      [addressId, req.user!.userId]
    );
    if (owned.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json(errorResponse('Address not found'));
    }

    // Exactly one default per user, so clearing and setting must be atomic.
    await client.query('UPDATE addresses SET is_default = false WHERE user_id = $1', [req.user!.userId]);
    await client.query('UPDATE addresses SET is_default = true WHERE id = $1', [addressId]);
    await client.query('COMMIT');

    return res.json(successResponse(null, 'Default address updated'));
  } catch {
    await client.query('ROLLBACK');
    return res.status(500).json(errorResponse('Internal server error'));
  } finally {
    client.release();
  }
}
