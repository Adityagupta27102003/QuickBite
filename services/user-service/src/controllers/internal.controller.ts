import { Request, Response } from 'express';
import { z } from 'zod';
import { query } from '../config/db';
import { successResponse, errorResponse, DriverContact } from '@quickbite/shared';

const UserIdSchema = z.string().uuid();

/**
 * A user's name and phone, for another service to pass on. Deliberately does
 * no authorization of its own beyond the internal token: whether a caller may
 * see this person's contact details depends on an order, which only
 * order-service knows about. It decides, then asks here.
 */
export async function getUserContact(req: Request, res: Response) {
  try {
    const id = UserIdSchema.safeParse(req.params.id);
    if (!id.success) return res.status(400).json(errorResponse('Invalid user id'));

    const users = await query<{ name: string; phone: string | null }>(
      'SELECT name, phone FROM users WHERE id = $1',
      [id.data]
    );
    if (users.length === 0) return res.status(404).json(errorResponse('User not found'));

    const contact: DriverContact = { name: users[0].name, phone: users[0].phone || null };
    return res.json(successResponse(contact));
  } catch (err) {
    console.error('getUserContact error:', err);
    return res.status(500).json(errorResponse('Internal server error'));
  }
}
