// Shared helpers for the Cloudflare Pages Functions (plain JS: no build step).
//
// Environment variables (Pages project > Settings > Variables):
//   API_ORIGIN    https://<your-service>.onrender.com   (required)
//   PROXY_SECRET  same random value as the API's PROXY_SECRET (recommended)

const HOP_BY_HOP = ['connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'host', 'content-length'];

/** Forward a request to the API unchanged (method, body, cookies). */
export async function proxyToApi(context, { cacheSeconds = 0 } = {}) {
  const { request, env } = context;
  if (!env.API_ORIGIN) return new Response('API_ORIGIN is not configured', { status: 500 });
  const url = new URL(request.url);
  const target = new URL(url.pathname + url.search, env.API_ORIGIN);
  const headers = new Headers(request.headers);
  for (const h of HOP_BY_HOP) headers.delete(h);
  headers.set('x-forwarded-host', url.host);
  headers.set('x-forwarded-proto', 'https');
  const ip = request.headers.get('cf-connecting-ip');
  if (ip) headers.set('cf-connecting-ip', ip);
  if (env.PROXY_SECRET) headers.set('x-proxy-secret', env.PROXY_SECRET);
  const init = {
    method: request.method,
    headers,
    body: ['GET', 'HEAD'].includes(request.method) ? undefined : request.body,
    redirect: 'manual',
  };
  if (cacheSeconds && request.method === 'GET') init.cf = { cacheEverything: true, cacheTtl: cacheSeconds };
  try {
    const res = await fetch(target, init);
    const out = new Response(res.body, res);
    out.headers.delete('x-powered-by');
    return out;
  } catch {
    return new Response(JSON.stringify({ error: { message: 'Our service is temporarily unavailable. Please try again in a few minutes.', code: 'upstream_unreachable' } }), {
      status: 503,
      headers: { 'content-type': 'application/json', 'retry-after': '60', 'cache-control': 'no-store' },
    });
  }
}

/** Replace the default <head> block in index.html with the route's tags. */
export function injectHead(html, head) {
  return html.replace(/<!--app-head-->[\s\S]*?<!--\/app-head-->/, `<!--app-head-->${head}<!--/app-head-->`);
}

/**
 * Fetch the route's head tags from the API. Cached at the edge for 10 minutes
 * and bounded to 2.5 seconds: if the API is asleep the page is served at once
 * with the default tags rather than waiting for a cold start.
 */
export async function fetchHead(context, path, search) {
  const { env } = context;
  if (!env.API_ORIGIN) return null;
  const target = new URL('/api/seo/head', env.API_ORIGIN);
  target.searchParams.set('path', path);
  if (search) target.searchParams.set('search', search.replace(/^\?/, ''));
  const cache = caches.default;
  const key = new Request(target.toString(), { method: 'GET' });
  const hit = await cache.match(key);
  if (hit) return hit.json();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2500);
  try {
    const res = await fetch(target, {
      signal: ctrl.signal,
      headers: env.PROXY_SECRET ? { 'x-proxy-secret': env.PROXY_SECRET } : {},
    });
    if (!res.ok) return null;
    const data = await res.json();
    const stored = new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=600' } });
    context.waitUntil(cache.put(key, stored));
    return data;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
