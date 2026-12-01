import type { Request, Response } from 'express';
import { isValidObjectId } from 'mongoose';
import { z } from 'zod';
import { publicBaseUrl } from '../config/env.js';
import { Review } from '../models/misc.js';
import { Order } from '../models/Order.js';
import { Product } from '../models/Product.js';
import { AuditLog, RolePermissions } from '../models/Rbac.js';
import { Sale } from '../models/Sale.js';
import { UserSubscription } from '../models/Subscription.js';
import { ROLES, User, type Role } from '../models/User.js';
import { company } from '../services/company.js';
import { sendEmail } from '../services/email.js';
import { hashPassword, randomToken } from '../services/password.js';
import {
  ALL_PERMISSIONS,
  CONFIGURABLE_ROLES,
  DEFAULT_PERMISSIONS,
  PERMISSIONS,
  RANK,
  ROLE_LABEL,
  assertNotLastChief,
  assertReauth,
  audit,
  canAssignRole,
  canManageUser,
  hasPermission,
  invalidatePermissions,
  loadRolePermissions,
  permissionsOf,
  type Permission,
} from '../services/rbac.js';
import { signReset } from '../services/tokens.js';
import { badRequest, conflict, forbidden, HttpError, notFound } from '../utils/http.js';
import { escapeRegex } from '../utils/text.js';

const INVITE_SECONDS = 72 * 3600;
const PER_PAGE = 25;

// ------------------------------------------------------------------ schemas
const trimmed = (max: number) => z.string().trim().max(max);
const optionalText = (max: number) => z.preprocess((v) => (typeof v === 'string' ? v.trim() : v === null ? undefined : v), z.string().max(max).optional());
const usernameField = z.string({ error: 'Enter a username.' }).trim().min(3, 'Username must be at least 3 characters.').max(80)
  .regex(/^[A-Za-z0-9 ._-]+$/, 'Use only letters, numbers, spaces, dots, dashes and underscores.');
const emailField = z.string({ error: 'Enter an email address.' }).trim().toLowerCase().email('Enter a valid email address.').max(120);
const roleField = z.enum(ROLES, { error: 'Choose a valid role.' });
const createSchema = z.object({
  username: usernameField,
  email: emailField,
  phone: optionalText(20),
  location: optionalText(120),
  role: roleField,
  confirmPassword: z.string().optional(),
});
const updateSchema = z.object({
  username: usernameField.optional(),
  email: emailField.optional(),
  phone: optionalText(20),
  location: optionalText(120),
  bio: optionalText(2000),
});
const roleChangeSchema = z.object({ role: roleField, confirmPassword: z.string().optional() });
const statusSchema = z.object({ active: z.boolean({ error: 'Say whether the account should be active.' }), reason: optionalText(300) });
const listQuery = z.object({
  page: z.coerce.number().int().min(1).catch(1).default(1),
  q: trimmed(80).catch('').default(''),
  role: z.enum([...ROLES, 'all', 'staff_all']).catch('all').default('all'),
  status: z.enum(['all', 'active', 'suspended']).catch('all').default('all'),
});
const rolesSchema = z.object({
  // Only the roles being changed need to be sent.
  roles: z.partialRecord(z.enum(CONFIGURABLE_ROLES), z.array(z.enum(ALL_PERMISSIONS as [Permission, ...Permission[]]))),
  confirmPassword: z.string().optional(),
});
const auditQuery = z.object({
  page: z.coerce.number().int().min(1).catch(1).default(1),
  category: z.enum(['all', 'admin', 'security', 'auth']).catch('all').default('all'),
  status: z.enum(['all', 'success', 'failure']).catch('all').default('all'),
  q: trimmed(80).catch('').default(''),
  user: z.string().regex(/^[a-f0-9]{24}$/).optional().catch(undefined),
});

// ------------------------------------------------------------------ helpers
const ACCOUNT_FIELDS = 'username email phone role verified isActive batchNumber createdAt lastLogin location bio system';
const snapshot = (u: Record<string, any>) => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
  username: u.username, email: u.email, phone: u.phone || '', role: u.role, isActive: u.isActive !== false, location: u.location || '',
});
const userOut = (u: Record<string, any>) => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
  id: String(u._id), username: u.username, email: u.email, phone: u.phone || '', role: u.role, roleLabel: ROLE_LABEL[u.role as Role] || u.role,
  verified: Boolean(u.verified), isActive: u.isActive !== false, batchNumber: u.batchNumber || '', location: u.location || '', bio: u.bio || '',
  createdAt: u.createdAt, lastLogin: u.lastLogin || null, system: Boolean(u.system),
});
async function loadTarget(id: unknown) {
  if (!isValidObjectId(id)) throw notFound('User not found.');
  const u = await User.findById(id);
  if (!u || u.system) throw notFound('User not found.');
  return u;
}
const deny = (why: string | null) => {
  if (why) throw forbidden(why);
};
/** Roles this person may hand out (used to build the role menu). */
function assignableRoles(actor: { _id: unknown; role?: string | null }, creating: boolean): Role[] {
  return ROLES.filter((r) => !canAssignRole(actor, r, creating));
}
const auditLogOut = (r: Record<string, any>) => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
  id: String(r._id), action: r.action, category: r.category, status: r.status, message: r.message || '',
  actor: r.actorName || '', actorRole: r.actorRole || '', targetType: r.targetType || '', targetLabel: r.targetLabel || '', targetId: r.targetId || '',
  before: r.before ?? null, after: r.after ?? null, ip: r.ip || '', userAgent: r.userAgent || '', createdAt: r.createdAt,
});

async function sendSetPasswordLink(user: { _id: unknown; username: string; email: string; passwordHash?: string | null }, invite: boolean) {
  const link = `${publicBaseUrl()}/reset-password/${signReset(String(user._id), user.passwordHash, invite ? INVITE_SECONDS : undefined)}`;
  const name = company().name;
  const emailed = await sendEmail(
    invite
      ? {
          subject: `Your ${name} account is ready`,
          to: user.email,
          text: `Hi ${user.username},\n\nAn account has been created for you on ${name}.\n\nUsername: ${user.username}\n\nChoose your password here (link valid for 3 days):\n${link}\n\nThen sign in at ${publicBaseUrl()}/login\n\n${name}`,
        }
      : {
          subject: `Reset your ${name} password`,
          to: user.email,
          text: `Hi ${user.username},\n\nAn administrator started a password reset for your account. Choose a new password here (valid for 1 hour):\n${link}\n\nIf you did not expect this, contact us.\n\n${name}`,
        },
  );
  return { emailed, link };
}

// ==================================================================== list
export async function listUsers(req: Request, res: Response) {
  const q = listQuery.parse(req.query);
  const filter: Record<string, unknown> = { system: { $ne: true } };
  if (q.role === 'staff_all') filter.role = { $in: ['chief_admin', 'admin', 'staff', 'cashier'] };
  else if (q.role !== 'all') filter.role = q.role;
  if (q.status === 'active') filter.isActive = { $ne: false };
  if (q.status === 'suspended') filter.isActive = false;
  if (q.q) {
    const rx = new RegExp(escapeRegex(q.q), 'i');
    filter.$or = [{ username: rx }, { email: rx }, { phone: rx }];
  }
  const base = { system: { $ne: true } };
  const [rows, total, all, admins, active, suspended, recent] = await Promise.all([
    User.find(filter, ACCOUNT_FIELDS).sort({ createdAt: -1 }).skip((q.page - 1) * PER_PAGE).limit(PER_PAGE).lean(),
    User.countDocuments(filter),
    User.countDocuments(base),
    User.countDocuments({ ...base, role: { $in: ['admin', 'chief_admin'] } }),
    User.countDocuments({ ...base, isActive: { $ne: false } }),
    User.countDocuments({ ...base, isActive: false }),
    User.find(base, 'username role createdAt').sort({ createdAt: -1 }).limit(5).lean(),
  ]);
  res.json({
    users: rows.map(userOut),
    page: q.page,
    pages: Math.max(1, Math.ceil(total / PER_PAGE)),
    total,
    stats: { total: all, admins, active, suspended },
    recent: recent.map((u) => ({ id: String(u._id), username: u.username, role: u.role, createdAt: u.createdAt })),
    canCreateRoles: assignableRoles(req.user!, true),
  });
}

export async function getUser(req: Request, res: Response) {
  const u = await loadTarget(req.params.id);
  const id = String(u._id);
  const showLog = hasPermission(req.user, 'audit_logs.read') || hasPermission(req.user, 'users.read');
  const [activity, logins] = showLog
    ? await Promise.all([
        AuditLog.find({ $or: [{ targetId: id }, { actor: u._id }], category: { $ne: 'auth' } }).sort({ createdAt: -1 }).limit(30).lean(),
        AuditLog.find({ category: 'auth', $or: [{ actor: u._id }, { targetId: id }] }).sort({ createdAt: -1 }).limit(20).lean(),
      ])
    : [[], []];
  const manage = (perm: Permission) => !canManageUser(req.user!, u, perm);
  res.json({
    user: userOut(u.toObject()),
    permissions: permissionsOf(u.role),
    activity: activity.map(auditLogOut),
    logins: logins.map(auditLogOut),
    allowed: {
      edit: manage('users.update'),
      suspend: manage('users.suspend'),
      resetPassword: manage('users.reset_password'),
      delete: manage('users.delete') && hasPermission(req.user, u.role === 'admin' ? 'admins.delete' : 'users.delete'),
      roles: canManageUser(req.user!, u, 'users.manage_roles') ? [] : assignableRoles(req.user!, false),
    },
  });
}

// ================================================================== create
export async function createUser(req: Request, res: Response) {
  const body = createSchema.parse(req.body);
  deny(canAssignRole(req.user!, body.role, true));
  if (RANK[body.role] >= RANK.admin) await assertReauth(req); // creating an admin or chief
  const [byName, byEmail] = await Promise.all([
    User.exists({ username: new RegExp(`^${escapeRegex(body.username)}$`, 'i') }),
    User.exists({ email: body.email }),
  ]);
  if (byName) throw conflict('That username is already taken.');
  if (byEmail) throw conflict('That email address is already registered.');
  let user;
  try {
    // Nobody (not even the admin) knows the starting password: the new
    // person chooses their own through the emailed link.
    user = await User.create({
      username: body.username, email: body.email, phone: body.phone, location: body.location, role: body.role,
      verified: RANK[body.role] >= RANK.cashier, passwordHash: await hashPassword(randomToken(32)),
    });
  } catch (err) {
    if ((err as { code?: number }).code === 11000) throw conflict('That username or email is already registered.');
    throw err;
  }
  const { emailed, link } = await sendSetPasswordLink(user, true);
  await audit(req, { action: 'user.create', target: { type: 'user', id: user._id, label: user.username }, after: snapshot(user), message: emailed ? 'invitation emailed' : 'invitation email failed; link shown to admin' });
  res.status(201).json({
    user: userOut(user.toObject()),
    emailed,
    // Only when the email could not be sent, so the admin can pass it on securely.
    link: emailed ? undefined : link,
    message: emailed
      ? `${ROLE_LABEL[body.role]} account "${user.username}" created. An email with a link to choose a password was sent to ${user.email}.`
      : `${ROLE_LABEL[body.role]} account "${user.username}" created, but the email could not be sent. Share the link below with them securely.`,
  });
}

// ================================================================== update
export async function updateUser(req: Request, res: Response) {
  const body = updateSchema.parse(req.body);
  const u = await loadTarget(req.params.id);
  deny(canManageUser(req.user!, u, 'users.update'));
  const before = snapshot(u);
  if (body.username && body.username.toLowerCase() !== u.username.toLowerCase()) {
    if (await User.exists({ username: new RegExp(`^${escapeRegex(body.username)}$`, 'i'), _id: { $ne: u._id } })) throw conflict('That username is already taken.');
  }
  if (body.email && body.email !== u.email && (await User.exists({ email: body.email, _id: { $ne: u._id } }))) throw conflict('That email address is already registered.');
  if (body.username) u.username = body.username;
  if (body.email) u.email = body.email;
  if (body.phone !== undefined) u.phone = body.phone;
  if (body.location !== undefined) u.location = body.location;
  if (body.bio !== undefined) u.bio = body.bio;
  await u.save();
  await audit(req, { action: 'user.update', target: { type: 'user', id: u._id, label: u.username }, before, after: snapshot(u) });
  res.json({ user: userOut(u.toObject()), message: `${u.username}'s details were saved.` });
}

export async function changeRole(req: Request, res: Response) {
  const { role } = roleChangeSchema.parse(req.body);
  const u = await loadTarget(req.params.id);
  deny(canManageUser(req.user!, u, 'users.manage_roles'));
  if (u.role === role) return res.json({ message: `${u.username} is already ${ROLE_LABEL[role]}.` });
  deny(canAssignRole(req.user!, role, false));
  // Taking an admin/chief role away needs the same authority as giving it.
  deny(canAssignRole(req.user!, u.role as Role, false));
  if (u.role === 'chief_admin') await assertNotLastChief(u);
  if (RANK[role] >= RANK.admin || RANK[u.role as Role] >= RANK.admin) await assertReauth(req);
  const before = snapshot(u);
  u.role = role;
  if (role !== 'chief_admin') u.batchNumber = undefined;
  u.tokenVersion = (u.tokenVersion ?? 0) + 1; // new access applies from their next sign-in everywhere
  await u.save();
  await audit(req, { action: 'user.role_change', target: { type: 'user', id: u._id, label: u.username }, before: { role: before.role }, after: { role } });
  res.json({ user: userOut(u.toObject()), message: `${u.username} is now ${ROLE_LABEL[role]}.` });
}

export async function setStatus(req: Request, res: Response) {
  const { active, reason } = statusSchema.parse(req.body);
  const u = await loadTarget(req.params.id);
  deny(canManageUser(req.user!, u, 'users.suspend'));
  if (!active) await assertNotLastChief(u);
  if (u.isActive === active) return res.json({ message: `${u.username} is already ${active ? 'active' : 'suspended'}.`, isActive: active });
  u.isActive = active;
  u.tokenVersion = (u.tokenVersion ?? 0) + 1; // signs them out everywhere
  await u.save();
  await audit(req, { action: active ? 'user.activate' : 'user.suspend', target: { type: 'user', id: u._id, label: u.username }, before: { isActive: !active }, after: { isActive: active }, message: reason });
  res.json({ isActive: active, message: active ? `${u.username} can sign in again.` : `${u.username} is suspended and has been signed out.` });
}

/** Kept for the old Users page: flips suspended/active. */
export async function toggleSuspend(req: Request, res: Response) {
  const u = await loadTarget(req.params.id);
  req.body = { active: !u.isActive };
  return setStatus(req, res);
}

export async function sendResetLink(req: Request, res: Response) {
  const u = await loadTarget(req.params.id);
  deny(canManageUser(req.user!, u, 'users.reset_password'));
  const { emailed, link } = await sendSetPasswordLink(u, false);
  await audit(req, { action: 'user.password_reset_link', target: { type: 'user', id: u._id, label: u.username }, message: emailed ? 'emailed to user' : 'email failed; link shown to admin' });
  res.json({
    emailed,
    link: emailed ? undefined : link,
    message: emailed ? `A password-reset link was emailed to ${u.email}.` : 'The email could not be sent. Share the link below with them securely (valid 1 hour).',
  });
}

export async function deleteUser(req: Request, res: Response) {
  const u = await loadTarget(req.params.id);
  deny(canManageUser(req.user!, u, 'users.delete'));
  deny(hasPermission(req.user, u.role === 'admin' ? 'admins.delete' : 'users.delete') ? null : 'You do not have permission to delete this account.');
  await assertNotLastChief(u);
  await assertReauth(req);
  const [orders, sales, products, reviews, subs] = await Promise.all([
    Order.exists({ user: u._id }), Sale.exists({ cashier: u._id }), Product.exists({ farmer: u._id }),
    Review.exists({ user: u._id }), UserSubscription.exists({ user: u._id }),
  ]);
  if (orders || sales || products || reviews || subs) {
    throw new HttpError(409, `${u.username} has orders, sales, listings, reviews or subscriptions on record, so the account cannot be deleted. Suspend it instead.`, 'has_records');
  }
  const before = snapshot(u);
  await User.deleteOne({ _id: u._id });
  await audit(req, { action: 'user.delete', target: { type: 'user', id: u._id, label: before.username }, before });
  res.json({ message: `${before.username}'s account was deleted.` });
}

// =========================================================== roles (chief)
export async function getRoles(_req: Request, res: Response) {
  const map = await loadRolePermissions();
  res.json({
    catalog: Object.entries(PERMISSIONS).map(([key, label]) => ({ key, label })),
    roles: [
      { key: 'chief_admin', label: ROLE_LABEL.chief_admin, configurable: false, permissions: ALL_PERMISSIONS },
      ...CONFIGURABLE_ROLES.map((r) => ({ key: r, label: ROLE_LABEL[r], configurable: true, permissions: [...(map.get(r) || [])], defaults: DEFAULT_PERMISSIONS[r] })),
      { key: 'farmer', label: ROLE_LABEL.farmer, configurable: false, permissions: [] },
      { key: 'customer', label: ROLE_LABEL.customer, configurable: false, permissions: [] },
    ],
  });
}

export async function saveRoles(req: Request, res: Response) {
  const body = rolesSchema.parse(req.body);
  await assertReauth(req);
  const before = Object.fromEntries([...(await loadRolePermissions()).entries()].map(([k, v]) => [k, [...v].sort()]));
  if (!Object.keys(body.roles).length) throw badRequest('Nothing to save.');
  for (const [role, perms] of Object.entries(body.roles)) {
    if (!perms) continue;
    await RolePermissions.updateOne({ _id: role }, { $set: { permissions: [...new Set(perms)].sort(), updatedBy: req.user!._id } }, { upsert: true });
  }
  invalidatePermissions();
  const after = Object.fromEntries([...(await loadRolePermissions()).entries()].map(([k, v]) => [k, [...v].sort()]));
  await audit(req, { action: 'roles.permissions_change', target: { type: 'roles', label: Object.keys(body.roles).join(', ') }, before, after });
  res.json({ message: 'Permissions saved. They apply immediately, on everyone\'s next action.' });
}

// ============================================================ audit (read)
export async function auditLogList(req: Request, res: Response) {
  const q = auditQuery.parse(req.query);
  const filter: Record<string, unknown> = {};
  if (q.category !== 'all') filter.category = q.category;
  if (q.status !== 'all') filter.status = q.status;
  if (q.user) filter.$or = [{ actor: q.user }, { targetId: q.user }];
  if (q.q) {
    const rx = new RegExp(escapeRegex(q.q), 'i');
    filter.$and = [{ $or: [{ action: rx }, { actorName: rx }, { targetLabel: rx }, { message: rx }, { ip: rx }] }];
  }
  const per = 50;
  const [rows, total, failures24h] = await Promise.all([
    AuditLog.find(filter).sort({ createdAt: -1 }).skip((q.page - 1) * per).limit(per).lean(),
    AuditLog.countDocuments(filter),
    AuditLog.countDocuments({ status: 'failure', createdAt: { $gt: new Date(Date.now() - 86400000) } }),
  ]);
  res.set('Cache-Control', 'no-store').json({ entries: rows.map(auditLogOut), page: q.page, pages: Math.max(1, Math.ceil(total / per)), total, failures24h });
}
