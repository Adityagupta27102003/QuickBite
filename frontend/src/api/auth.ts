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
