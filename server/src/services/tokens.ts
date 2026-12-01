import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export const SESSION_COOKIE = 'bf_session';
export const SESSION_DAYS = 14;
export const RESET_MAX_AGE_SECONDS = 3600;

type SessionClaims = { sub: string; v: number; typ: 'session' };
type ResetClaims = { sub: string; fp: string; typ: 'reset' };

export function signSession(userId: string, tokenVersion: number): string {
  return jwt.sign({ sub: userId, v: tokenVersion, typ: 'session' } satisfies SessionClaims, env.JWT_SECRET, {
    expiresIn: `${SESSION_DAYS}d`,
    algorithm: 'HS256',
  });
}

export function verifySession(token: string): SessionClaims | null {
  try {
    const claims = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] }) as SessionClaims;
    return claims.typ === 'session' ? claims : null;
  } catch {
    return null;
  }
}

/** Fingerprint of the current password: a reset link dies once it is used. */
const fingerprint = (passwordHash?: string | null) =>
  crypto.createHash('sha256').update(String(passwordHash || '')).digest('base64url').slice(0, 16);

/** One-use link (dies once the password changes). Invitations live longer. */
export function signReset(userId: string, passwordHash?: string | null, maxAgeSeconds = RESET_MAX_AGE_SECONDS): string {
  return jwt.sign({ sub: userId, fp: fingerprint(passwordHash), typ: 'reset' } satisfies ResetClaims, env.JWT_SECRET, {
    expiresIn: maxAgeSeconds,
    algorithm: 'HS256',
  });
}

export function verifyReset(token: string): ResetClaims | null {
  try {
    const claims = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] }) as ResetClaims;
    return claims.typ === 'reset' ? claims : null;
  } catch {
    return null;
  }
}

export function resetMatches(claims: ResetClaims, passwordHash?: string | null): boolean {
  return claims.fp === fingerprint(passwordHash);
}
