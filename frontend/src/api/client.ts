import { useAuthStore } from '../store/authStore';

const BASE_URL = import.meta.env.VITE_API_BASE_URL;
const ASSET_ORIGIN = BASE_URL.replace(/\/api\/v1\/?$/, '');

interface ApiResponse<T> {
  success: boolean;
  data?: T;
  message?: string;
  error?: string;
}

export class ApiError extends Error {
  status: number;
  /** Payload the server attached to the error, e.g. the updated payment on a decline. */
  data?: unknown;
  constructor(message: string, status: number, data?: unknown) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

// Uploaded images come back as gateway-relative paths (e.g. "/uploads/x.jpg");
// this resolves them against the gateway's origin for use in <img src>.
export function assetUrl(path?: string | null): string {
  if (!path) return '';
  return path.startsWith('http') ? path : `${ASSET_ORIGIN}${path}`;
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

async function fetchWithAuthRetry(path: string, buildInit: () => RequestInit): Promise<Response> {
  const doFetch = () => fetch(`${BASE_URL}${path}`, buildInit());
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

  return res;
}

async function parseApiResponse<T>(res: Response): Promise<T> {
  const body: ApiResponse<T> = await res
    .json()
    .catch(() => ({ success: false, error: 'Invalid server response' }) as ApiResponse<T>);

  if (!res.ok || !body.success) {
    throw new ApiError(body.error || `Request failed with status ${res.status}`, res.status, body.data);
  }

  return body.data as T;
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetchWithAuthRetry(path, () => {
    const { accessToken } = useAuthStore.getState();
    const headers = new Headers(options.headers);
    headers.set('Content-Type', 'application/json');
    if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
    return { ...options, headers };
  });
  return parseApiResponse<T>(res);
}

// Separate from apiFetch because file uploads must NOT set Content-Type
// themselves - the browser needs to set it (with the multipart boundary).
export async function apiUpload<T>(path: string, formData: FormData): Promise<T> {
  const res = await fetchWithAuthRetry(path, () => {
    const { accessToken } = useAuthStore.getState();
    const headers = new Headers();
    if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
    return { method: 'POST', headers, body: formData };
  });
  return parseApiResponse<T>(res);
}
