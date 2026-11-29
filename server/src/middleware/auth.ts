import type { NextFunction, Request, Response } from 'express';
import { isValidObjectId } from 'mongoose';
import { env, isProd } from '../config/env.js';
import { User, isAdmin, isChief, canManageProducts, canUsePos, canManagePos, type UserDoc } from '../models/User.js';
import { SESSION_COOKIE, SESSION_DAYS, signSession, verifySession } from '../services/tokens.js';
import { forbidden, unauthorized } from '../utils/http.js';

declare module 'express-serve-static-core' {
  interface Request {
    user?: UserDoc | null;
  }
}

export function setSessionCookie(res: Response, user: UserDoc) {
  res.cookie(SESSION_COOKIE, signSession(String(user._id), user.tokenVersion ?? 0), {
    httpOnly: true,
    secure: isProd || env.COOKIE_SAMESITE === 'none',
    sameSite: env.COOKIE_SAMESITE,
    maxAge: SESSION_DAYS * 24 * 3600 * 1000,
    path: '/',
  });
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(SESSION_COOKIE, {
    httpOnly: true,
    secure: isProd || env.COOKIE_SAMESITE === 'none',
    sameSite: env.COOKIE_SAMESITE,
    path: '/',
  });
}

/**
 * Resolve the signed-in user (if any) on every request. A suspended account,
 * or a session issued before a password change, is treated as signed out.
 */
export async function loadUser(req: Request, res: Response, next: NextFunction) {
  req.user = null;
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) return next();
  const claims = verifySession(token);
  if (!claims || !isValidObjectId(claims.sub)) {
    clearSessionCookie(res);
    return next();
  }
  try {
    const user = await User.findById(claims.sub);
    if (!user || !user.isActive || (user.tokenVersion ?? 0) !== claims.v) {
      clearSessionCookie(res);
      return next();
    }
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) return next(unauthorized());
  next();
}

const gate =
  (check: (role?: string | null) => boolean, message: string) => (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(unauthorized());
    if (!check(req.user.role)) return next(forbidden(message));
    next();
  };

export const requireAdmin = gate(isAdmin, 'Admin access required.');
export const requireChief = gate(isChief, 'Chief admin access required.');
export const requireProductManager = gate(canManageProducts, 'You do not have permission to manage products.');
export const requirePos = gate(canUsePos, 'Point-of-sale access required.');
export const requirePosManager = gate(canManagePos, 'Administrator access required for that action.');

/** The shape of the signed-in user the client receives. */
export function sessionUser(user: UserDoc | null | undefined) {
  if (!user) return null;
  const role = user.role;
  return {
    id: String(user._id),
    username: user.username,
    email: user.email,
    phone: user.phone || '',
    role,
    avatar: user.avatar || '',
    bio: user.bio || '',
    location: user.location || '',
    verified: Boolean(user.verified),
    batchNumber: user.batchNumber || '',
    createdAt: user.get('createdAt'),
    can: {
      admin: isAdmin(role),
      chief: isChief(role),
      manageProducts: canManageProducts(role),
      pos: canUsePos(role),
      managePos: canManagePos(role),
    },
  };
}
