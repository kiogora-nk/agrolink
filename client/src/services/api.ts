/**
 * The one way the app talks to the API.
 *
 * - Same-origin by default (`/api/...`): in production the Cloudflare Pages
 *   proxy forwards it to the API, so the session cookie stays first-party.
 *   VITE_API_URL can point at an api. subdomain instead.
 * - Sends X-Requested-With on every call (the server's CSRF check).
 * - Turns every failure into an ApiError with a message safe to show.
 * - Reports slow requests so the UI can say the server is waking up (free
 *   hosting sleeps when idle and takes up to a minute to start).
 */
export const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

export class ApiError extends Error {
  status: number;
  code?: string;
  fields?: Record<string, string>;
  reference?: string | null;
  constructor(status: number, message: string, extra: { code?: string; fields?: Record<string, string>; reference?: string | null } = {}) {
    super(message);
    this.status = status;
    this.code = extra.code;
    this.fields = extra.fields;
    this.reference = extra.reference;
  }
}

// ------------------------------------------------------- slow-request signal
type Listener = (slow: boolean) => void;
const listeners = new Set<Listener>();
let slowCount = 0;
export function onSlowRequests(fn: Listener) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const emitSlow = () => listeners.forEach((l) => l(slowCount > 0));

type Options = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  form?: FormData;
  timeoutMs?: number;
  signal?: AbortSignal;
};

export async function api<T = unknown>(path: string, opts: Options = {}): Promise<T> {
  const method = opts.method || (opts.body || opts.form ? 'POST' : 'GET');
  const headers: Record<string, string> = { 'X-Requested-With': 'fetch', Accept: 'application/json' };
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  // Generous: a cold start on the free tier can take ~60 seconds.
  const timeoutMs = opts.timeoutMs ?? (method === 'GET' ? 75_000 : 90_000);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new DOMException('timeout', 'TimeoutError')), timeoutMs);
  opts.signal?.addEventListener('abort', () => ctrl.abort(opts.signal!.reason), { once: true });
  let markedSlow = false;
  const slowTimer = setTimeout(() => {
    markedSlow = true;
    slowCount++;
    emitSlow();
  }, 4000);

  let res: Response;
  try {
    res = await fetch(API_BASE + path, { method, headers, body, credentials: 'include', signal: ctrl.signal });
  } catch (err) {
    if (opts.signal?.aborted) throw err;
    const timedOut = (err as DOMException)?.name === 'TimeoutError' || ctrl.signal.reason?.name === 'TimeoutError';
    throw new ApiError(
      0,
      timedOut
        ? 'The server took too long to answer. Please try again.'
        : navigator.onLine === false
          ? 'You appear to be offline. Check your connection and try again.'
          : 'We could not reach the server. Please check your connection and try again.',
      { code: timedOut ? 'timeout' : 'network' },
    );
  } finally {
    clearTimeout(timer);
    clearTimeout(slowTimer);
    if (markedSlow) {
      slowCount--;
      emitSlow();
    }
  }

  const type = res.headers.get('content-type') || '';
  if (!res.ok) {
    let payload: { error?: { message?: string; code?: string; fields?: Record<string, string>; reference?: string | null } } = {};
    if (type.includes('application/json')) payload = await res.json().catch(() => ({}));
    const fallback =
      res.status === 503 || res.status === 502 || res.status === 504
        ? 'Our service is temporarily unavailable. Please try again in a few minutes.'
        : res.status === 429
          ? 'Too many requests. Please wait a moment and try again.'
          : 'Something went wrong. Please try again.';
    throw new ApiError(res.status, payload.error?.message || fallback, {
      code: payload.error?.code,
      fields: payload.error?.fields,
      reference: payload.error?.reference,
    });
  }
  if (res.status === 204) return undefined as T;
  if (type.includes('application/json')) return (await res.json()) as T;
  return (await res.blob()) as unknown as T;
}

/** Build FormData from plain values (skips undefined/null, keeps files). */
export function toForm(values: Record<string, unknown>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) {
    if (v === undefined || v === null) continue;
    if (v instanceof File) fd.append(k, v);
    else if (v instanceof FileList) {
      if (v[0]) fd.append(k, v[0]);
    } else if (typeof v === 'boolean') fd.append(k, v ? 'on' : '');
    else fd.append(k, String(v));
  }
  return fd;
}

/** Download a file endpoint (PDF receipts, reports) with the session cookie. */
export async function download(path: string, filename: string) {
  const blob = await api<Blob>(path, { timeoutMs: 90_000 });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const newToken = () =>
  (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/-/g, '').slice(0, 32);
