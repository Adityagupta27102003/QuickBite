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

/**
 * Revokes the stored refresh token server-side. Clearing local state alone
 * would leave the token usable until it expired.
 */
export function logout(): Promise<null> {
  return apiFetch('/auth/logout', { method: 'POST' });
}
