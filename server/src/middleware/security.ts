import type { NextFunction, Request, Response } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { allowedOrigins, env, isTest } from '../config/env.js';
import { forbidden, HttpError } from '../utils/http.js';

/**
 * CSRF protection for cookie-authenticated, state-changing requests.
 *
 * The session cookie is SameSite=Lax, so other sites cannot make it ride
 * along on a cross-site POST in the first place. As a second layer every
 * unsafe request must carry the X-Requested-With header (which a plain HTML
 * form cannot set, and which forces a CORS preflight cross-origin) and, when
 * the browser sends an Origin, it must be one of ours.
 */
const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);
export function csrfGuard(req: Request, _res: Response, next: NextFunction) {
  if (SAFE.has(req.method)) return next();
  // Secret-authenticated server-to-server calls (no cookie). originalUrl, not
  // path: this guard is mounted under /api, where req.path drops the prefix.
  const url = req.originalUrl.split('?')[0];
  if (url.startsWith('/api/cron/') || url.startsWith('/api/payments/mpesa/callback/')) return next();
  if (req.get('x-requested-with') !== 'fetch') return next(forbidden('Request blocked (missing CSRF header).'));
  const origin = req.get('origin');
  if (origin && origin !== 'null') {
    const self = `${req.protocol}://${req.get('host')}`;
    const allowed = allowedOrigins();
    if (origin !== self && !allowed.includes(origin.replace(/\/+$/, ''))) {
      return next(forbidden('Request blocked (unknown origin).'));
    }
  }
  next();
}

/**
 * Client IP for rate limiting. Behind the Cloudflare Pages proxy the real
 * visitor IP arrives in CF-Connecting-IP; it is only trusted when the proxy
 * also presents the shared PROXY_SECRET, so it cannot be spoofed by calling
 * the API directly.
 */
export function clientIp(req: Request): string {
  if (env.PROXY_SECRET && req.get('x-proxy-secret') === env.PROXY_SECRET) {
    const cf = req.get('cf-connecting-ip');
    if (cf) return cf;
  }
  return req.ip || 'unknown';
}

const limiter = (windowMs: number, limit: number, message: string) =>
  rateLimit({
    windowMs,
    limit: isTest ? 10_000 : limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (req) => ipKeyGenerator(clientIp(req)),
    handler: (_req, _res, next) => next(new HttpError(429, message, 'rate_limited')),
  });

export const globalLimiter = limiter(60 * 60 * 1000, 1500, 'Too many requests. Please wait a few minutes and try again.');
export const loginLimiter = limiter(60 * 1000, 10, 'Too many login attempts. Please wait a minute and try again.');
export const registerLimiter = limiter(60 * 1000, 5, 'Too many sign-up attempts. Please wait a minute and try again.');
export const resetLimiter = limiter(60 * 1000, 5, 'Too many attempts. Please wait a minute and try again.');
export const orderLimiter = limiter(60 * 1000, 20, 'Too many orders in a short time. Please wait a minute.');
export const posLimiter = limiter(60 * 1000, 60, 'Too many checkouts in a short time. Please wait a minute.');
export const climateLimiter = limiter(60 * 1000, 30, 'Too many weather checks. Please wait a minute.');
export const formLimiter = limiter(60 * 1000, 10, 'Too many submissions. Please wait a minute and try again.');
export const clientErrorLimiter = limiter(60 * 1000, 10, 'Too many reports.');
