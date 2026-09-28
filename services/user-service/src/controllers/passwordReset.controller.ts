import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'crypto';
import { z } from 'zod';
import { query, getClient } from '../config/db';
import redis from '../config/redis';
import { sendMail } from '../utils/mailer';
import { successResponse, errorResponse } from '@quickbite/shared';

/**
 * Password reset by emailed link.
 *
 * The properties that matter, and where each comes from:
 * - The response never says whether an email is registered (same message,
 *   and the email is sent without awaiting SMTP).
 * - Only a hash of the token is stored; the token exists only in the email.
 * - A link works once, for RESET_TTL_MINUTES, and asking again replaces it.
 * - Using it signs the account out everywhere a refresh token was issued.
 */

export const RESET_TTL_MINUTES = 30;
/** One email per address per minute, so the endpoint cannot flood an inbox. */
export const REQUEST_COOLDOWN_SECONDS = 60;

export const FORGOT_PASSWORD_MESSAGE =
  'If an account exists for that email, we have sent a link to reset its password.';

const ForgotPasswordSchema = z.object({
  email: z.string().email(),
});

const ResetPasswordSchema = z.object({
  token: z.string().min(32).max(128),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

export function hashToken(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function resetEmail(name: string, link: string) {
  return {
    subject: 'Reset your QuickBite password',
    text:
      `Hi ${name},\n\n` +
      `Someone asked to reset the password for your QuickBite account. If it was you, open this link within ${RESET_TTL_MINUTES} minutes:\n\n` +
      `${link}\n\n` +
      `If it was not you, ignore this email - your password has not changed.\n`,
    html:
      `<p>Hi ${escapeHtml(name)},</p>` +
      `<p>Someone asked to reset the password for your QuickBite account. If it was you, ` +
      `<a href="${escapeHtml(link)}">choose a new password</a> within ${RESET_TTL_MINUTES} minutes.</p>` +
      `<p>If it was not you, ignore this email - your password has not changed.</p>`,
  };
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export async function forgotPassword(req: Request, res: Response) {
  try {
    const parsed = ForgotPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json(errorResponse(parsed.error.errors[0].message));
    }
    const { email } = parsed.data;

    // Keyed on a hash so Redis never holds a list of addresses people typed.
    const fresh = await redis.set(
      `pwreset:cooldown:${hashToken(email.toLowerCase())}`,
      '1',
      'EX',
      REQUEST_COOLDOWN_SECONDS,
      'NX'
    );
    if (!fresh) return res.json(successResponse(null, FORGOT_PASSWORD_MESSAGE));

    const users = await query<{ id: string; name: string; email: string }>(
      'SELECT id, name, email FROM users WHERE email = $1',
      [email]
    );
    if (users.length === 0) return res.json(successResponse(null, FORGOT_PASSWORD_MESSAGE));
    const user = users[0];

    const token = randomBytes(32).toString('base64url');
    // A new request replaces any link still outstanding, so only the latest works.
    await query('DELETE FROM password_reset_tokens WHERE user_id = $1 AND used_at IS NULL', [user.id]);
    await query(
      `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
       VALUES ($1, $2, NOW() + make_interval(mins => $3))`,
      [user.id, hashToken(token), RESET_TTL_MINUTES]
    );

    // In the fragment, not the query string: browsers never send a fragment to
    // any server, so the token cannot leak into access logs or a Referer header.
    const base = (process.env.APP_BASE_URL || 'http://localhost:8081').replace(/\/+$/, '');
    const link = `${base}/reset-password#token=${token}`;

    // Not awaited: waiting on SMTP would make a registered address answer
    // measurably slower than an unknown one, which is the enumeration this
    // endpoint is careful to avoid everywhere else.
    sendMail({ to: user.email, ...resetEmail(user.name, link) }).catch((err) =>
      console.error('password reset email failed:', err)
    );

    return res.json(successResponse(null, FORGOT_PASSWORD_MESSAGE));
  } catch (err) {
    console.error('forgotPassword error:', err);
    return res.status(500).json(errorResponse('Internal server error'));
  }
}

export async function resetPassword(req: Request, res: Response) {
  const parsed = ResetPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json(errorResponse(parsed.error.errors[0].message));
  }
  const { token, password } = parsed.data;

  let userId: string;
  const client = await getClient();
  try {
    await client.query('BEGIN');

    // The conditional UPDATE is the claim: of two submissions of the same link
    // racing each other, only one gets a row back.
    const claimed = await client.query<{ user_id: string }>(
      `UPDATE password_reset_tokens SET used_at = NOW()
       WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()
       RETURNING user_id`,
      [hashToken(token)]
    );
    if (claimed.rows.length === 0) {
      await client.query('ROLLBACK');
      return res
        .status(400)
        .json(errorResponse('This reset link is invalid or has expired. Request a new one.'));
    }
    userId = claimed.rows[0].user_id;

    const passwordHash = await bcrypt.hash(password, 12);
    await client.query('UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2', [
      passwordHash,
      userId,
    ]);
    await client.query('DELETE FROM password_reset_tokens WHERE user_id = $1 AND used_at IS NULL', [userId]);

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    console.error('resetPassword error:', err);
    return res.status(500).json(errorResponse('Internal server error'));
  } finally {
    client.release();
  }

  // Whoever knew the old password may still hold a session. The refresh token
  // is what keeps one alive, so revoking it ends that session when its current
  // access token expires.
  await redis.del(`refresh:${userId}`).catch((err) => console.error('refresh revoke failed:', err));

  return res.json(successResponse(null, 'Your password has been changed. Log in with the new one.'));
}
