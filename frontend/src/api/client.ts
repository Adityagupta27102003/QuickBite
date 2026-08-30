import { useAuthStore } from '../store/authStore';

const BASE_URL = import.meta.env.VITE_API_BASE_URL;

interface ApiResponse<T> {
  success: boolean;
  data?: T;
  message?: string;
  error?: string;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

let refreshPromise: Promise<boolean> | null = null;

async function refreshAccessToken(): Promise<boolean> {
  const { refreshToken, setTokens, logout } = useAuthStore.getState();
  if (!refreshToken) return false;
  try {
    const res = await fetch(`${BASE_URL}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: refreshToken }),
    });
    const body: ApiResponse<{ accessToken: string; refreshToken: string }> = await res.json();
    if (!res.ok || !body.success || !body.data) throw new Error('refresh failed');
    setTokens(body.data.accessToken, body.data.refreshToken);
    return true;
  } catch {
    logout();
    return false;
  }
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const doFetch = async (): Promise<Response> => {
    const { accessToken } = useAuthStore.getState();
    const headers = new Headers(options.headers);
    headers.set('Content-Type', 'application/json');
    if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
    return fetch(`${BASE_URL}${path}`, { ...options, headers });
  };

  let res = await doFetch();

  if (res.status === 401 && useAuthStore.getState().refreshToken) {
    if (!refreshPromise) {
      refreshPromise = refreshAccessToken().finally(() => {
        refreshPromise = null;
      });
    }
    const refreshed = await refreshPromise;
    if (refreshed) res = await doFetch();
  }

  const body: ApiResponse<T> = await res
    .json()
    .catch(() => ({ success: false, error: 'Invalid server response' }) as ApiResponse<T>);

  if (!res.ok || !body.success) {
    throw new ApiError(body.error || `Request failed with status ${res.status}`, res.status);
  }

  return body.data as T;
}
