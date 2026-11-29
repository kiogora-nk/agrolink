import { fetchHead, injectHead } from './_lib/edge.js';

const PRIVATE = ['/admin', '/chief-admin', '/pos', '/dashboard', '/my-orders', '/profile', '/notifications', '/order/', '/upload-product', '/reset-password'];
const NOINDEX = ['/login', '/register', '/forgot-password', '/u/'];

/**
 * Runs in front of every page request on Cloudflare Pages. For HTML page
 * loads it swaps the generic <head> for the route's real title, description,
 * canonical URL, Open Graph tags and JSON-LD (so Google and WhatsApp/Facebook
 * previews see them without running JavaScript), sets 404 for missing
 * products/posts, and keeps private areas out of search results.
 */
export async function onRequest(context) {
  const { request } = context;
  const url = new URL(request.url);
  const p = url.pathname;
  // API, uploads, sitemap/robots and static files pass straight through.
  if (request.method !== 'GET' || p.startsWith('/api/') || p.startsWith('/uploads/') || /\.[a-z0-9]{2,5}$/i.test(p)) {
    return context.next();
  }
  // Redirect www to the apex (one canonical host).
  if (url.hostname.startsWith('www.')) {
    url.hostname = url.hostname.slice(4);
    return Response.redirect(url.toString(), 301);
  }
  const res = await context.next();
  if (!(res.headers.get('content-type') || '').includes('text/html')) return res;

  const headers = new Headers(res.headers);
  headers.set('cache-control', 'public, max-age=0, must-revalidate');
  if (PRIVATE.some((x) => p.startsWith(x))) headers.set('x-robots-tag', 'noindex, nofollow');
  else if (NOINDEX.some((x) => p.startsWith(x))) headers.set('x-robots-tag', 'noindex, follow');

  const meta = await fetchHead(context, p, url.search);
  if (!meta?.head) return new Response(res.body, { status: res.status, headers });
  const html = injectHead(await res.text(), meta.head);
  headers.delete('content-length');
  return new Response(html, { status: meta.status === 404 ? 404 : res.status, headers });
}
