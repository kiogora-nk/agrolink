import type { NextFunction, Request, Response } from 'express';
import { logger } from '../config/logger.js';
import { clientIp } from '../middleware/security.js';
import { AuditLog, RolePermissions } from '../models/Rbac.js';
import { User, type Role } from '../models/User.js';
import { forbidden, HttpError, unauthorized } from '../utils/http.js';
import { verifyPassword } from './password.js';

/**
 * Role-based access control.
 *
 * Every protected API route asks for a PERMISSION, never a role name. The
 * chief admin always has every permission. Admin, staff and cashier get the
 * permissions the chief admin configures (defaults below). Farmers and
 * customers (buyers) hold no admin permissions; their own account features
 * (ordering, listing produce) are ordinary signed-in actions.
 */
export const PERMISSIONS = {
  'users.read': 'See users and their details',
  'users.create': 'Add users (customers, farmers, staff, cashiers)',
  'users.update': 'Edit user details',
  'users.suspend': 'Suspend and reactivate users',
  'users.delete': 'Delete users who have no orders, sales or listings',
  'users.manage_roles': 'Change roles of customers, farmers, staff and cashiers',
  'users.reset_password': 'Send password-reset links to users',
  'admins.create': 'Create admin accounts',
  'admins.update': 'Edit, suspend or change admin accounts',
  'admins.delete': 'Delete admin accounts',
  'products.manage': 'Add, edit, approve and delete products',
  'orders.manage': 'See and update orders',
  'payments.read': 'See payments and subscription payments',
  'payments.manage': 'Record payments by hand',
  'subscriptions.manage': 'Configure and switch subscriptions',
  'reports.read': 'Download and send reports',
  'analytics.read': 'See dashboards and statistics',
  'settings.manage': 'Site settings and email setup',
  'audit_logs.read': 'Read the audit log and login history',
  'content.manage': 'Edit site content and blog posts',
  'messages.manage': 'Read and answer contact messages',
  'training.manage': 'Handle training requests',
  'notifications.send': 'Send notifications to users',
  'errors.manage': 'See and resolve error reports',
  'pos.use': 'Use the point-of-sale till',
  'pos.manage': 'Confirm payments, void sales, daily summary',
} as const;
export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

/** Roles whose permissions the chief admin can change. */
export const CONFIGURABLE_ROLES = ['admin', 'staff', 'cashier'] as const;
type ConfigurableRole = (typeof CONFIGURABLE_ROLES)[number];

/** Defaults match what each role could do before RBAC, so nothing breaks. */
export const DEFAULT_PERMISSIONS: Record<ConfigurableRole, Permission[]> = {
  admin: [
    'users.read', 'users.create', 'users.update', 'users.suspend', 'users.manage_roles', 'users.reset_password',
    'products.manage', 'orders.manage', 'payments.read', 'analytics.read',
    'content.manage', 'messages.manage', 'training.manage', 'notifications.send', 'errors.manage',
    'pos.use', 'pos.manage',
  ],
  staff: ['products.manage', 'orders.manage', 'messages.manage', 'training.manage', 'pos.use'],
  cashier: ['pos.use'],
};

/** Who outranks whom (higher manages lower, never the other way round). */
export const RANK: Record<Role, number> = { chief_admin: 100, admin: 50, staff: 30, cashier: 20, farmer: 10, customer: 10 };
export const ROLE_LABEL: Record<Role, string> = {
  chief_admin: 'Chief admin', admin: 'Admin', staff: 'Staff', cashier: 'Cashier', farmer: 'Farmer', customer: 'Buyer (customer)',
};

// -------------------------------------------------------- permission cache
// Read on every request, so cached briefly; saving clears it at once, so a
// revoked permission stops working on the very next request.
let cache: { at: number; map: Map<string, Set<Permission>> } | null = null;
const CACHE_MS = 15_000;

export function invalidatePermissions() {
  cache = null;
}

export async function loadRolePermissions(): Promise<Map<string, Set<Permission>>> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.map;
  const rows = await RolePermissions.find({ _id: { $in: [...CONFIGURABLE_ROLES] } }).lean();
  const map = new Map<string, Set<Permission>>();
  for (const role of CONFIGURABLE_ROLES) {
    const row = rows.find((r) => r._id === role);
    const list = (row ? row.permissions : DEFAULT_PERMISSIONS[role]).filter((p): p is Permission => p in PERMISSIONS);
    map.set(role, new Set(list));
  }
  cache = { at: Date.now(), map };
  return map;
}

/** Synchronous view of the cache (filled on every request by loadUser). */
export function permissionsOf(role?: string | null): Permission[] {
  if (role === 'chief_admin') return [...ALL_PERMISSIONS];
  if (!role || !(CONFIGURABLE_ROLES as readonly string[]).includes(role)) return [];
  const set = cache?.map.get(role);
  return set ? [...set] : [...DEFAULT_PERMISSIONS[role as ConfigurableRole]];
}

export function hasPermission(user: { role?: string | null } | null | undefined, perm: Permission): boolean {
  if (!user) return false;
  return permissionsOf(user.role).includes(perm);
}

/** Any admin-area permission at all (opens the admin dashboard). */
export const ADMIN_AREA: Permission[] = ALL_PERMISSIONS.filter((p) => !p.startsWith('pos.'));
export const isStaffArea = (role?: string | null) => permissionsOf(role).some((p) => ADMIN_AREA.includes(p));

// ------------------------------------------------------------------ audit
type AuditInput = {
  action: string;
  category?: 'admin' | 'security' | 'auth';
  target?: { type: string; id?: unknown; label?: string } | null;
  before?: unknown;
  after?: unknown;
  status?: 'success' | 'failure';
  message?: string;
  actor?: { _id: unknown; username?: string; role?: string | null } | null;
};

/** Never throws: a logging problem must not break the action itself. */
export async function audit(req: Request | null, input: AuditInput): Promise<void> {
  const actor = input.actor === undefined ? req?.user ?? null : input.actor;
  try {
    await AuditLog.create({
      actor: actor?._id as never,
      actorName: actor?.username,
      actorRole: actor?.role ?? undefined,
      action: input.action,
      category: input.category || 'admin',
      targetType: input.target?.type,
      targetId: input.target?.id !== undefined && input.target?.id !== null ? String(input.target.id) : undefined,
      targetLabel: input.target?.label?.slice(0, 120),
      before: input.before,
      after: input.after,
      status: input.status || 'success',
      message: input.message?.slice(0, 300),
      ip: req ? clientIp(req).slice(0, 64) : undefined,
      userAgent: req?.get('user-agent')?.slice(0, 200),
    });
  } catch (err) {
    logger.error({ err: (err as Error).message, action: input.action }, 'Audit log write failed');
  }
}

// ------------------------------------------------------------- middleware
/**
 * Central authorization: the request needs ANY ONE of the listed permissions.
 * Denials by signed-in users are recorded as security events.
 */
export function requirePermission(...perms: Permission[]) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      if (!req.user) return next(unauthorized());
      await loadRolePermissions();
      if (perms.some((p) => hasPermission(req.user, p))) return next();
      void audit(req, {
        action: 'access.denied', category: 'security', status: 'failure',
        message: `${req.method} ${req.originalUrl.split('?')[0]} needs ${perms.join(' or ')}`.slice(0, 300),
      });
      next(forbidden('You do not have permission to do that.'));
    } catch (err) {
      next(err);
    }
  };
}

export function requireChiefAdmin(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) return next(unauthorized());
  if (req.user.role === 'chief_admin') return next();
  void audit(req, { action: 'access.denied', category: 'security', status: 'failure', message: `${req.method} ${req.originalUrl.split('?')[0]} needs chief admin` });
  next(forbidden('Chief admin access required.'));
}

/** Sensitive actions: the signed-in person must type their password again. */
export async function assertReauth(req: Request): Promise<void> {
  const password = typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';
  const fresh = await User.findById(req.user!._id, 'passwordHash').lean();
  if (!password || !(await verifyPassword(password, fresh?.passwordHash))) {
    await audit(req, { action: 'reauth.failed', category: 'security', status: 'failure', message: 'Wrong password for a sensitive action' });
    throw new HttpError(403, 'Please re-enter your password correctly to confirm this action.', 'reauth_required');
  }
}

// ----------------------------------------------------- hierarchy (who may)
type Actor = { _id: unknown; role?: string | null };
type Target = { _id: unknown; role?: string | null };
const isSelf = (a: Actor, t: Target) => String(a._id) === String(t._id);

/** May the actor manage this account at all (edit, suspend, reset)? */
export function canManageUser(actor: Actor, target: Target, perm: Permission): string | null {
  if (isSelf(actor, target)) return 'Use your own profile page to change your account; you cannot change your own access.';
  if (target.role === 'chief_admin') return actor.role === 'chief_admin' ? null : 'Only a chief admin can change a chief admin.';
  if (target.role === 'admin') {
    const need: Permission = perm === 'users.delete' ? 'admins.delete' : 'admins.update';
    return hasPermission(actor, need) ? null : 'You do not have permission to change admin accounts.';
  }
  return hasPermission(actor, perm) ? null : 'You do not have permission to do that.';
}

/** May the actor give this role to someone (new account or role change)? */
export function canAssignRole(actor: Actor, role: Role, creating: boolean): string | null {
  if (role === 'chief_admin') return actor.role === 'chief_admin' ? null : 'Only a chief admin can create or appoint a chief admin.';
  if (role === 'admin') {
    return hasPermission(actor, creating ? 'admins.create' : 'admins.update') ? null : 'You do not have permission to create or appoint admins.';
  }
  return hasPermission(actor, creating ? 'users.create' : 'users.manage_roles') ? null : 'You do not have permission to assign that role.';
}

/** The last active chief admin can never be demoted, suspended or deleted. */
export async function assertNotLastChief(target: Target & { isActive?: boolean | null }): Promise<void> {
  if (target.role !== 'chief_admin') return;
  const others = await User.countDocuments({ role: 'chief_admin', isActive: true, _id: { $ne: target._id } });
  if (others === 0) throw new HttpError(409, 'This is the last active chief admin. Appoint another chief admin first.', 'last_chief');
}

/**
 * Records every state-changing admin, chief or POS request (who, what, which
 * item, from where, success or failure) once the response is sent. Handlers
 * that write their own detailed entry (user management, roles) are skipped.
 */
const SELF_LOGGED = [/^\/users(\/|$)/, /^\/roles$/, /^\/staff$/];
export function auditRequests(area: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
    if (SELF_LOGGED.some((rx) => rx.test(req.path))) return next();
    res.on('finish', () => {
      if (!req.user || res.statusCode === 401) return;
      const route = (req.route?.path as string | undefined) || req.path;
      const ok = res.statusCode < 400;
      void audit(req, {
        action: `${area}:${req.method} ${route}`.slice(0, 60),
        category: res.statusCode === 403 ? 'security' : 'admin',
        target: req.params?.id ? { type: route.split('/')[1] || area, id: req.params.id, label: `${route.split('/')[1] || area} ${req.params.id}` } : null,
        status: ok ? 'success' : 'failure',
        message: ok ? undefined : `HTTP ${res.statusCode}`,
      });
    });
    next();
  };
}
