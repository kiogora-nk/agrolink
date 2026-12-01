import type { Request, Response } from 'express';
import { publicBaseUrl } from '../config/env.js';
import { PasswordResetRequest } from '../models/misc.js';
import { User } from '../models/User.js';
import { clearSessionCookie, sessionUser, setSessionCookie } from '../middleware/auth.js';
import { company } from '../services/company.js';
import { sendEmail } from '../services/email.js';
import { notifyAdmins } from '../services/notify.js';
import { audit } from '../services/rbac.js';
import { hashPassword, needsRehash, verifyPassword } from '../services/password.js';
import { resetMatches, signReset, verifyReset } from '../services/tokens.js';
import { badRequest, conflict, HttpError } from '../utils/http.js';
import { escapeRegex, maskEmail } from '../utils/text.js';
import * as v from '../validators/index.js';

export function me(req: Request, res: Response) {
  res.set('Cache-Control', 'private, no-store');
  res.json({ user: sessionUser(req.user) });
}

/** Exact, case-insensitive username match (old accounts used mixed case). */
const usernameQuery = (u: string) => ({ username: new RegExp(`^${escapeRegex(u)}$`, 'i') });

export async function register(req: Request, res: Response) {
  if (req.user) return res.json({ user: sessionUser(req.user), message: 'You are already signed in.' });
  const body = v.registerSchema.parse(req.body);
  const [byName, byEmail] = await Promise.all([
    User.exists(usernameQuery(body.username)),
    User.exists({ email: body.email }),
  ]);
  if (byName) throw conflict('Username already exists.');
  if (byEmail) throw conflict('Email already exists.');
  try {
    const user = await User.create({
      username: body.username,
      email: body.email,
      phone: body.phone,
      role: body.role,
      passwordHash: await hashPassword(body.password),
    });
    setSessionCookie(res, user);
    res.status(201).json({ user: sessionUser(user), message: `Registration successful! Welcome to ${company().name}.` });
  } catch (err) {
    if ((err as { code?: number }).code === 11000) throw conflict('That username or email is already registered.');
    throw err;
  }
}

export async function login(req: Request, res: Response) {
  const body = v.loginSchema.parse(req.body);
  const id = body.username.trim();
  const user = await User.findOne({ $or: [{ email: id.toLowerCase() }, { username: id }] });
  const fallback = user ? null : await User.findOne(usernameQuery(id));
  const account = user || fallback;
  const ok = account && !account.system && (await verifyPassword(body.password, account.passwordHash));
  if (!account || !ok) {
    // Login history: failed attempts are kept (never the password typed).
    await audit(req, {
      action: 'auth.login_failed', category: 'auth', status: 'failure', actor: null,
      target: account ? { type: 'user', id: account._id, label: account.username } : { type: 'user', label: id.slice(0, 80) },
      message: account ? 'Wrong password' : 'Unknown username or email',
    });
    throw new HttpError(401, 'Invalid username or password.', 'invalid_credentials');
  }
  if (!account.isActive) {
    await audit(req, { action: 'auth.login_blocked', category: 'auth', status: 'failure', actor: account, target: { type: 'user', id: account._id, label: account.username }, message: 'Suspended account' });
    throw new HttpError(403, 'Your account has been deactivated.', 'suspended');
  }
  account.lastLogin = new Date();
  // Upgrade old pbkdf2 hashes transparently on a successful login.
  if (needsRehash(account.passwordHash)) account.passwordHash = await hashPassword(body.password);
  await account.save();
  setSessionCookie(res, account);
  await audit(req, { action: 'auth.login', category: 'auth', actor: account, target: { type: 'user', id: account._id, label: account.username } });
  res.json({ user: sessionUser(account), message: `Welcome, ${account.username}!` });
}

export function logout(_req: Request, res: Response) {
  clearSessionCookie(res);
  res.json({ message: 'You have been logged out.' });
}

async function sendResetLink(user: { _id: unknown; username: string; email: string; passwordHash?: string | null }) {
  const token = signReset(String(user._id), user.passwordHash);
  const link = `${publicBaseUrl()}/reset-password/${token}`;
  const name = company().name;
  return sendEmail({
    subject: `Reset your ${name} password`,
    to: user.email,
    text:
      `Hi ${user.username},\n\nWe received a request to reset your password. ` +
      `Click the link below within 1 hour to set a new one:\n\n${link}\n\n` +
      `If you did not request this, you can safely ignore this email.\n\n${name}`,
  });
}

/**
 * Step 1 of recovery. Always answers the same way whether or not the account
 * exists, so the form cannot be used to discover who has an account.
 */
export async function forgotPassword(req: Request, res: Response) {
  const body = v.forgotSchema.parse(req.body);
  const id = body.identifier.trim();
  const user =
    body.method === 'phone'
      ? await User.findOne({ phone: id, system: { $ne: true } })
      : await User.findOne({ $or: [{ email: id.toLowerCase() }, { username: id }], system: { $ne: true } });
  if (user?.email) {
    await sendResetLink(user);
    if (body.method === 'phone') {
      return res.json({
        message: `If that number is registered, a reset link has been sent to the email on file (${maskEmail(user.email)}).`,
        maskedEmail: maskEmail(user.email),
        showAdminOption: true,
      });
    }
    return res.json({ message: 'If that account exists, a reset link is on its way to the email address.', showAdminOption: true });
  }
  res.json({
    message: 'We could not send a reset link automatically. If you no longer have access to your email, request admin help below.',
    showAdminOption: true,
    tone: 'info',
  });
}

export async function checkResetToken(req: Request, res: Response) {
  const claims = verifyReset(String(req.params.token));
  const user = claims ? await User.findById(claims.sub, 'passwordHash isActive').lean() : null;
  const valid = Boolean(claims && user && user.isActive && resetMatches(claims, user.passwordHash));
  res.json({ valid });
}

export async function resetPassword(req: Request, res: Response) {
  const body = v.resetSchema.parse(req.body);
  const claims = verifyReset(body.token);
  const user = claims ? await User.findById(claims.sub) : null;
  if (!claims || !user || !resetMatches(claims, user.passwordHash)) {
    throw badRequest('That reset link is invalid or has expired. Please request a new one.');
  }
  user.passwordHash = await hashPassword(body.password);
  user.tokenVersion = (user.tokenVersion ?? 0) + 1; // sign out other sessions
  await user.save();
  await audit(req, { action: 'auth.password_reset', category: 'auth', actor: user, target: { type: 'user', id: user._id, label: user.username } });
  clearSessionCookie(res);
  res.json({ message: 'Your password has been reset. You can now log in.' });
}

/** Last resort: queue a manual reset for an admin to handle by phone. */
export async function requestAdminReset(req: Request, res: Response) {
  const body = v.adminResetRequestSchema.parse(req.body);
  const identifier = body.identifier || '';
  const phone = body.contactPhone || '';
  const or: Record<string, unknown>[] = [];
  if (identifier) or.push({ email: identifier.toLowerCase() }, { username: identifier }, { phone: identifier });
  if (phone) or.push({ phone });
  const user = or.length ? await User.findOne({ $or: or, system: { $ne: true } }, '_id phone').lean() : null;
  await PasswordResetRequest.create({
    user: user?._id,
    identifier,
    contactPhone: phone || user?.phone || undefined,
  });
  await notifyAdmins('Password reset help requested', `A user (${identifier || phone}) needs a manual password reset.`, 'reset_request');
  res.status(201).json({
    message: 'Your request has been sent to our team. We will contact you by phone or WhatsApp to help you reset your password.',
  });
}

export async function changePassword(req: Request, res: Response) {
  const body = v.changePasswordSchema.parse(req.body);
  const user = req.user!;
  if (!(await verifyPassword(body.currentPassword, user.passwordHash))) {
    throw badRequest('Your current password is incorrect.');
  }
  user.passwordHash = await hashPassword(body.newPassword);
  user.tokenVersion = (user.tokenVersion ?? 0) + 1;
  await user.save();
  setSessionCookie(res, user); // keep this device signed in, drop the others
  await audit(req, { action: 'auth.password_change', category: 'auth', target: { type: 'user', id: user._id, label: user.username } });
  res.json({ message: 'Your password has been changed successfully.' });
}
