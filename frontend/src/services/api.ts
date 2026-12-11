const DEFAULT_REMOTE_API = 'https://trade-pulse-green.vercel.app';

export function getApiBase(): string {
  const configured = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
  if (configured) return configured;
  if (typeof window !== 'undefined' && (window as any).Capacitor?.isNativePlatform?.()) {
    return DEFAULT_REMOTE_API;
  }
  return '';
}

export function getAuthToken(): string | null {
  return localStorage.getItem('tradepulse_token');
}

export function setAuthToken(token: string | null): void {
  if (token) {
    localStorage.setItem('tradepulse_token', token);
  } else {
    localStorage.removeItem('tradepulse_token');
  }
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 15000): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: init.signal ?? controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

export async function apiRequest<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getAuthToken();
  const headers: Record<string, string> = {
    ...((options.headers as Record<string, string>) || {}),
  };
  if (!(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const url = `${getApiBase()}${path}`;
  const method = (options.method || 'GET').toUpperCase();
  const maxAttempts = method === 'GET' ? 2 : 1;

  let res: Response | null = null;
  let lastNetworkErr: unknown = null;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      res = await fetchWithTimeout(url, { ...options, headers });
      if (attempt + 1 < maxAttempts && (res.status === 502 || res.status === 503 || res.status === 504)) {
        await new Promise((r) => setTimeout(r, 400));
        continue;
      }
      break;
    } catch (err) {
      lastNetworkErr = err;
      if (attempt + 1 < maxAttempts) {
        await new Promise((r) => setTimeout(r, 400));
        continue;
      }
      throw new Error(err instanceof Error && err.name === 'AbortError' ? 'Request timed out. Please retry.' : 'Network connection error.');
    }
  }

  if (!res) {
    throw lastNetworkErr instanceof Error ? lastNetworkErr : new Error('Network connection error.');
  }

  if (res.status === 401) {
    setAuthToken(null);
  }

  if (!res.ok) {
    let errMsg = `HTTP ${res.status}`;
    try {
      const errData = await res.json();
      errMsg = errData.detail || errMsg;
    } catch {
      // ignore
    }
    throw new Error(errMsg);
  }

  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    return (await res.json()) as T;
  }
  return (await res.text()) as unknown as T;
}

export async function downloadWithAuth(path: string, filename: string): Promise<void> {
  const token = getAuthToken();
  const res = await fetchWithTimeout(`${getApiBase()}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
