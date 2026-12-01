import type { NextFunction, Request, Response } from 'express';
import { isValidObjectId } from 'mongoose';
import { env, isProd } from '../config/env.js';
import { User, isChief, type UserDoc } from '../models/User.js';
import { hasPermission, isStaffArea, loadRolePermissions, permissionsOf } from '../services/rbac.js';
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
    await loadRolePermissions(); // keeps permission checks current (15 s cache)
    next();
  } catch (err) {
    next(err);
  }
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) return next(unauthorized());
  next();
}

/** Farmers list their own produce; staff with products.manage list for the shop. */
export function requireProductManager(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) return next(unauthorized());
  if (req.user.role === 'farmer' || hasPermission(req.user, 'products.manage')) return next();
  next(forbidden('You do not have permission to manage products.'));
}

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
    // What the interface may show. The API checks every action again itself.
    permissions: permissionsOf(role),
    can: {
      admin: isStaffArea(role),
      chief: isChief(role),
      manageProducts: role === 'farmer' || hasPermission(user, 'products.manage'),
      pos: hasPermission(user, 'pos.use'),
      managePos: hasPermission(user, 'pos.manage'),
    },
  };
}
