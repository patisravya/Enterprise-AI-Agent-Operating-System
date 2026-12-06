import { staticApiFetch } from './staticDemoAdapter';

export const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api';
export const IS_STATIC_PAGES = import.meta.env.VITE_GITHUB_PAGES === 'true';

export function getStoredToken(): string | null {
  return localStorage.getItem('contextos_token');
}

export function setStoredToken(token: string | null) {
  if (token) localStorage.setItem('contextos_token', token);
  else localStorage.removeItem('contextos_token');
}

export function getStoredRefreshToken(): string | null {
  return localStorage.getItem('contextos_refresh_token');
}

export function setStoredRefreshToken(token: string | null) {
  if (token) localStorage.setItem('contextos_refresh_token', token);
  else localStorage.removeItem('contextos_refresh_token');
}

export function getStoredOrgId(): string | null {
  return localStorage.getItem('contextos_org_id');
}

export function setStoredOrgId(orgId: string | null) {
  if (orgId) localStorage.setItem('contextos_org_id', orgId);
  else localStorage.removeItem('contextos_org_id');
}

let refreshPromise: Promise<boolean> | null = null;

export async function tryRefreshAccessToken(): Promise<boolean> {
  if (IS_STATIC_PAGES) return true;
  if (refreshPromise) return refreshPromise;
  const rt = getStoredRefreshToken();
  if (!rt) return false;

  refreshPromise = (async () => {
    try {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: rt }),
      });
      if (!res.ok) return false;
      const data = await res.json();
      setStoredToken(data.access_token);
      if (data.refresh_token) setStoredRefreshToken(data.refresh_token);
      return true;
    } catch {
      return false;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

async function parseErrorMessage(res: Response): Promise<string> {
  let message = `Request failed (${res.status})`;
  try {
    const errJson = await res.json();
    if (Array.isArray(errJson.detail)) {
      message = errJson.detail.map((d: any) => d?.msg || JSON.stringify(d)).join('; ');
    } else if (typeof errJson.detail === 'string') {
      message = errJson.detail;
    } else if (typeof errJson.message === 'string') {
      message = errJson.message;
    }
  } catch {
    // ignore parse failure
  }
  return message;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { rawBody?: boolean; _retried?: boolean } = {}
): Promise<T> {
  if (IS_STATIC_PAGES) {
    return staticApiFetch<T>(path, options);
  }
  const token = getStoredToken();
  const orgId = getStoredOrgId();
  const headers = new Headers(options.headers || {});

  if (!options.rawBody && !(options.body instanceof FormData)) {
    if (!headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
  }
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (orgId) headers.set('X-Organization-Id', orgId);

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (
    res.status === 401 &&
    !options._retried &&
    !path.startsWith('/auth/login') &&
    !path.startsWith('/auth/register') &&
    !path.startsWith('/auth/refresh')
  ) {
    const refreshed = await tryRefreshAccessToken();
    if (refreshed) {
      return apiFetch<T>(path, { ...options, _retried: true });
    }
    setStoredToken(null);
    setStoredRefreshToken(null);
    window.dispatchEvent(new CustomEvent('contextos:session-expired'));
  }

  if (!res.ok) {
    throw new Error(await parseErrorMessage(res));
  }
  return res.json() as Promise<T>;
}

export function formatCurrency(val: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: val > 0 && val < 0.1 ? 4 : 2,
    maximumFractionDigits: val > 0 && val < 0.1 ? 4 : 2,
  }).format(val);
}

export function formatNumber(val: number): string {
  return new Intl.NumberFormat('en-US').format(val);
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

export function formatRelativeTime(iso?: string | null): string {
  if (!iso) return 'Never';
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
