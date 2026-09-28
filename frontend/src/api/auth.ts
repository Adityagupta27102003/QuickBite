import { apiFetch } from './client';
import { UserRole } from '@quickbite/shared';
import { AuthUser } from '../store/authStore';

interface AuthResult {
  accessToken: string;
  refreshToken: string;
  user: AuthUser;
}

export function login(email: string, password: string): Promise<AuthResult> {
  return apiFetch('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
}

export function register(input: {
  name: string;
  email: string;
  password: string;
  phone?: string;
  role?: UserRole;
}): Promise<AuthResult> {
  return apiFetch('/auth/register', { method: 'POST', body: JSON.stringify(input) });
}

export function getProfile(): Promise<AuthUser & { phone?: string; created_at: string }> {
  return apiFetch('/users/me');
}

export function updateProfile(input: { name?: string; phone?: string }): Promise<null> {
  return apiFetch('/users/me', { method: 'PATCH', body: JSON.stringify(input) });
}

/** Always resolves the same way, whether or not the email has an account. */
export function forgotPassword(email: string): Promise<null> {
  return apiFetch('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) });
}

export function resetPassword(token: string, password: string): Promise<null> {
  return apiFetch('/auth/reset-password', { method: 'POST', body: JSON.stringify({ token, password }) });
}

/**
 * Revokes the stored refresh token server-side. Clearing local state alone
 * would leave the token usable until it expired.
 */
export function logout(): Promise<null> {
  return apiFetch('/auth/logout', { method: 'POST' });
}
