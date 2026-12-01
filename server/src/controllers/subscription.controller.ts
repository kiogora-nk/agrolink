import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { clientIp } from '../middleware/security.js';
import {
  SubscriptionAudit,
  SubscriptionSettings,
  SubscriptionTransaction,
  UserSubscription,
  type SubAudience,
} from '../models/Subscription.js';
import { User } from '../models/User.js';
import { callbackUrl, mpesaConfigured, mpesaMissing, normaliseMsisdn, parseCallback, stkPush, stkQuery } from '../services/mpesa.js';
import {
  accessFor,
  announce,
  audienceOf,
  completePayment,
  failPayment,
  getSettings,
  invalidateSettings,
  livePlan,
  reconcileTxn,
  rolesFor,
  type Settings,
} from '../services/subscriptions.js';
import { badRequest, HttpError, notFound } from '../utils/http.js';
import { escapeRegex } from '../utils/text.js';

const DAY = 86400000;

// ------------------------------------------------------------------ schemas
const trimmed = (max: number) => z.string().trim().max(max, `Must be at most ${max} characters.`);
const planInput = z.object({
  planName: trimmed(80).min(3, 'Give the plan a name (at least 3 characters).'),
  description: trimmed(1000).default(''),
  benefits: z.array(trimmed(160)).max(12, 'At most 12 benefits.').default([]).transform((b) => b.filter(Boolean)),
  price: z.coerce.number({ error: 'Enter the price as a number.' }).min(0, 'Price cannot be negative.').max(1_000_000, 'Price is too high.')
    .refine((n) => Math.round(n * 100) === n * 100, 'Use at most 2 decimal places.'),
  currency: z.literal('KES').default('KES'),
  durationDays: z.coerce.number().int().min(1, 'Duration must be at least 1 day.').max(730, 'Duration can be at most 730 days.'),
  gracePeriodDays: z.coerce.number().int().min(0).max(90, 'Grace period can be at most 90 days.'),
  renewalReminderDays: z.coerce.number().int().min(0).max(30, 'Reminders can be at most 30 days before expiry.'),
  enforcement: z.enum(['block', 'notify']),
});
const settingsInput = z.object({ buyer: planInput, seller: planInput });
const activateInput = z.object({ audience: z.enum(['buyer', 'seller', 'both']), confirm: z.literal(true, { error: 'Please confirm the activation.' }) });
const deactivateInput = z.object({ audience: z.enum(['buyer', 'seller', 'all']) });
const checkoutInput = z.object({
  phone: z.string().trim().min(9, 'Enter your M-Pesa phone number.').max(20),
  idempotencyKey: z.string().min(8).max(64),
});
const manualInput = z.object({
  username: trimmed(80).min(1, 'Enter the username.'),
  receipt: z.preprocess((v) => (typeof v === 'string' ? v.trim().toUpperCase() : v), z.string().regex(/^[A-Z0-9]{6,20}$/, 'Enter the M-Pesa transaction code (6-20 letters and digits).')),
  note: trimmed(300).optional(),
});
const listQuery = z.object({
  page: z.coerce.number().int().min(1).catch(1).default(1),
  status: z.enum(['pending', 'active', 'expired', 'cancelled', 'unpaid', 'all']).catch('all').default('all'),
  audience: z.enum(['buyer', 'seller', 'all']).catch('all').default('all'),
  q: z.string().trim().max(60).catch('').default(''),
});
const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const analyticsQuery = z.object({
  from: dateOnly.optional().catch(undefined),
  to: dateOnly.optional().catch(undefined),
  audience: z.enum(['buyer', 'seller', 'all']).catch('all').default('all'),
});

// ------------------------------------------------------------------ helpers
const planOut = (p: Settings['buyer']) => ({
  active: Boolean(p.active), activatedAt: p.activatedAt || null, planName: p.planName || '', description: p.description || '',
  benefits: p.benefits || [], price: p.price ?? 0, currency: p.currency || 'KES', durationDays: p.durationDays ?? 30,
  gracePeriodDays: p.gracePeriodDays ?? 0, renewalReminderDays: p.renewalReminderDays ?? 0, enforcement: p.enforcement || 'block',
});
const snapshot = (s: Settings) => ({ enabled: Boolean(s.enabled), buyer: planOut(s.buyer), seller: planOut(s.seller) });

type AuditAudience = 'buyer' | 'seller' | 'both' | 'all' | 'user';
async function audit(req: Request, action: string, audience: AuditAudience | undefined, before: unknown, after: unknown, note?: string) {
  await SubscriptionAudit.create({ admin: req.user!._id, action, audience, before, after, ip: clientIp(req).slice(0, 64), note });
}

const subOut = (s: Record<string, any>) => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
  id: String(s._id), audience: s.audience, planName: s.planName || '', price: s.price, currency: s.currency || 'KES',
  durationDays: s.durationDays, status: s.status === 'active' && s.expiresAt && new Date(s.expiresAt) <= new Date() ? 'expired' : s.status,
  paymentStatus: s.paymentStatus, startAt: s.startAt || null, expiresAt: s.expiresAt || null, paymentReference: s.paymentReference || '',
  createdAt: s.createdAt, user: s.user && typeof s.user === 'object' && 'username' in s.user ? { username: s.user.username, email: s.user.email, role: s.user.role } : undefined,
});
const txnOut = (t: Record<string, any>) => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
  id: String(t._id), audience: t.audience, amount: t.amount, currency: t.currency || 'KES', method: t.method, status: t.status,
  receipt: t.mpesaReceipt || '', resultDesc: t.resultDesc || '', phone: t.phone ? `${String(t.phone).slice(0, 6)}***${String(t.phone).slice(-2)}` : '',
  verifiedAt: t.verifiedAt || null, createdAt: t.createdAt,
});

// =================================================================== users
/** What the signed-in user should see. Nothing at all while it is off. */
export async function mySubscription(req: Request, res: Response) {
  res.set('Cache-Control', 'private, no-store');
  const a = await accessFor(req.user!);
  if (!a.required || !a.plan) return res.json({ visible: false });
  const [subs, txns] = await Promise.all([
    UserSubscription.find({ user: req.user!._id, audience: a.audience }).sort({ createdAt: -1 }).limit(20).lean(),
    SubscriptionTransaction.find({ user: req.user!._id, audience: a.audience }).sort({ createdAt: -1 }).limit(20).lean(),
  ]);
  res.json({
    visible: true,
    audience: a.audience,
    plan: { planName: a.plan.planName || '', description: a.plan.description || '', benefits: a.plan.benefits || [], price: a.plan.price, currency: a.plan.currency || 'KES', durationDays: a.plan.durationDays, enforcement: a.plan.enforcement },
    access: { active: a.active, blocked: a.blocked, graceUntil: a.graceUntil, expiresAt: a.expiresAt },
    paymentsAvailable: mpesaConfigured(),
    history: subs.map(subOut),
    transactions: txns.map(txnOut),
  });
}

/** Start an M-Pesa payment (STK push to the user's phone). */
export async function checkout(req: Request, res: Response) {
  const body = checkoutInput.parse(req.body);
  const user = req.user!;
  const audience = audienceOf(user.role);
  const plan = livePlan(await getSettings(), audience);
  if (!audience || !plan) throw badRequest('Subscriptions are not active for your account.');
  if (!(plan.price > 0)) throw badRequest('This plan has no price set yet. Please try again later.');
  if (!mpesaConfigured()) throw new HttpError(503, 'Online M-Pesa payment is not available yet. Please contact us to pay, and an administrator will activate your subscription.', 'payments_unavailable');
  const phone = normaliseMsisdn(body.phone);
  if (!phone) throw badRequest('Enter a valid Safaricom number, e.g. 0712345678.');

  const repeat = await SubscriptionTransaction.findOne({ idempotencyKey: body.idempotencyKey, user: user._id }).lean();
  if (repeat) return res.json({ transaction: txnOut(repeat), message: 'This payment request was already sent. Check your phone.' });
  const recent = await SubscriptionTransaction.exists({ user: user._id, status: { $in: ['initiated', 'pending'] }, createdAt: { $gt: new Date(Date.now() - 2 * 60000) } });
  if (recent) throw badRequest('A payment request was sent to your phone in the last 2 minutes. Please complete or cancel it first.');

  const sub = await UserSubscription.create({ user: user._id, audience, planName: plan.planName, price: plan.price, currency: plan.currency || 'KES', durationDays: plan.durationDays, status: 'pending', paymentStatus: 'pending' });
  const txn = await SubscriptionTransaction.create({ user: user._id, subscription: sub._id, audience, amount: Math.ceil(plan.price), currency: 'KES', method: 'mpesa', phone, status: 'initiated', idempotencyKey: body.idempotencyKey });
  try {
    const r = await stkPush({ phone, amount: plan.price, accountReference: `SUB${String(txn._id).slice(-8)}`, description: 'Subscription' });
    txn.status = 'pending';
    txn.merchantRequestId = r.merchantRequestId;
    txn.checkoutRequestId = r.checkoutRequestId;
    await txn.save();
    res.status(201).json({ transaction: txnOut(txn.toObject()), message: 'Check your phone and enter your M-Pesa PIN to pay.' });
  } catch (err) {
    logger.error({ err: (err as Error).message }, 'M-Pesa STK push failed');
    await failPayment(txn._id, 'push', (err as Error).message);
    throw new HttpError(502, 'M-Pesa could not send the payment request right now. Please try again in a minute.', 'payment_push_failed');
  }
}

/** Poll one of my payments; settles it with Safaricom if it is still open. */
export async function myTransaction(req: Request, res: Response) {
  const id = String(req.params.id);
  if (!/^[a-f0-9]{24}$/.test(id)) throw notFound('Payment not found.');
  let txn = await SubscriptionTransaction.findOne({ _id: id, user: req.user!._id }).lean();
  if (!txn) throw notFound('Payment not found.');
  if (['initiated', 'pending'].includes(txn.status) && txn.createdAt && Date.now() - new Date(txn.createdAt).getTime() > 20000) {
    await reconcileTxn(txn);
    txn = await SubscriptionTransaction.findById(txn._id).lean();
  }
  res.set('Cache-Control', 'no-store').json({ transaction: txnOut(txn!) });
}

// ================================================================ callback
/** Safaricom's result callback. Always answers 200 so Daraja stops retrying. */
export async function mpesaCallback(req: Request, res: Response) {
  const given = Buffer.from(String(req.params.token || ''));
  const want = Buffer.from(env.MPESA_CALLBACK_TOKEN || '');
  if (!want.length || given.length !== want.length || !crypto.timingSafeEqual(given, want)) throw notFound();
  const ack = () => res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
  const cb = parseCallback(req.body);
  if (!cb) return ack();
  const txn = await SubscriptionTransaction.findOne({ checkoutRequestId: cb.checkoutRequestId });
  if (!txn) {
    logger.warn({ checkout: cb.checkoutRequestId }, 'M-Pesa callback for an unknown request');
    return ack();
  }
  if (!['initiated', 'pending'].includes(txn.status)) return ack(); // duplicate delivery
  if (cb.resultCode !== '0') {
    await failPayment(txn._id, cb.resultCode, cb.resultDesc || 'Payment not completed', cb.resultCode === '1032' ? 'cancelled' : 'failed');
    return ack();
  }
  if (cb.amount !== undefined && cb.amount < txn.amount) {
    logger.error({ txn: String(txn._id), paid: cb.amount, expected: txn.amount }, 'M-Pesa amount lower than expected');
    await failPayment(txn._id, 'amount', `Paid KES ${cb.amount}, expected KES ${txn.amount}`);
    return ack();
  }
  // Keep the receipt now; the unique index refuses a receipt already used.
  if (cb.receipt) {
    try {
      await SubscriptionTransaction.updateOne({ _id: txn._id, status: { $in: ['initiated', 'pending'] } }, { $set: { mpesaReceipt: cb.receipt } });
    } catch (err) {
      if ((err as { code?: number }).code === 11000) {
        await failPayment(txn._id, 'duplicate', `Receipt ${cb.receipt} was already used`);
        return ack();
      }
      throw err;
    }
  }
  // Do not take the callback's word for it: confirm with Safaricom directly.
  try {
    const q = await stkQuery(cb.checkoutRequestId);
    if (q.state === 'paid') await completePayment(txn._id, { receipt: cb.receipt, resultDesc: q.resultDesc });
    else if (q.state === 'failed') await failPayment(txn._id, q.resultCode || '', q.resultDesc || 'Not confirmed by M-Pesa');
    // pending: the hourly upkeep and the user's status check will settle it.
  } catch (err) {
    logger.warn({ err: (err as Error).message }, 'M-Pesa confirmation query failed; will retry');
  }
  ack();
}

// ============================================================ chief admin
export async function adminOverview(_req: Request, res: Response) {
  const s = await getSettings();
  const [buyers, sellers] = await Promise.all([
    User.countDocuments({ role: { $in: rolesFor('buyer') }, isActive: true }),
    User.countDocuments({ role: { $in: rolesFor('seller') }, isActive: true }),
  ]);
  res.set('Cache-Control', 'no-store').json({
    settings: snapshot(s),
    updatedAt: s.updatedAt || null,
    audienceSize: { buyer: buyers, seller: sellers },
    payments: {
      provider: 'M-Pesa (Daraja STK push)',
      configured: mpesaConfigured(),
      environment: env.MPESA_ENV,
      missing: mpesaMissing(),
      callbackUrl: env.MPESA_CALLBACK_TOKEN ? callbackUrl().replace(env.MPESA_CALLBACK_TOKEN, '<MPESA_CALLBACK_TOKEN>') : '',
    },
  });
}

/** Save prices and rules. Never switches anything on or off. */
export async function saveSettings(req: Request, res: Response) {
  const body = settingsInput.parse(req.body);
  const before = snapshot(await getSettings());
  const set: Record<string, unknown> = { updatedBy: req.user!._id };
  for (const a of ['buyer', 'seller'] as const) {
    for (const [k, v] of Object.entries(body[a])) set[`${a}.${k}`] = v;
  }
  await SubscriptionSettings.updateOne({ _id: 'global' }, { $set: set }, { upsert: true, runValidators: true });
  invalidateSettings();
  const after = snapshot(await getSettings());
  await audit(req, 'save_config', 'both', before, after);
  const live = [after.enabled && after.buyer.active ? 'buyers' : '', after.enabled && after.seller.active ? 'sellers' : ''].filter(Boolean);
  res.json({ settings: after, message: live.length ? `Saved. The new settings apply to ${live.join(' and ')} immediately.` : 'Saved. Subscriptions remain OFF - nothing is visible to users.' });
}

export async function activate(req: Request, res: Response) {
  const { audience } = activateInput.parse(req.body);
  const current = await getSettings();
  const before = snapshot(current);
  const targets: SubAudience[] = audience === 'both' ? ['buyer', 'seller'] : [audience];
  for (const t of targets) {
    const p = current[t];
    if (!(p.price > 0)) throw badRequest(`Set a ${t} price above 0 and save it before activating.`);
    if (!p.planName) throw badRequest(`Give the ${t} plan a name and save it before activating.`);
  }
  const now = new Date();
  const set: Record<string, unknown> = { enabled: true, updatedBy: req.user!._id };
  const newlyLive = targets.filter((t) => !(current.enabled && current[t].active));
  for (const t of targets) {
    set[`${t}.active`] = true;
    // The grace period counts from when the group was switched on.
    if (newlyLive.includes(t)) set[`${t}.activatedAt`] = now;
  }
  await SubscriptionSettings.updateOne({ _id: 'global' }, { $set: set }, { upsert: true });
  invalidateSettings();
  const after = snapshot(await getSettings());
  const notified: Record<string, number> = {};
  for (const t of newlyLive) notified[t] = await announce(t);
  await audit(req, 'activate', audience, before, after, newlyLive.length ? `announced to ${Object.entries(notified).map(([k, n]) => `${n} ${k}s`).join(', ')}` : 'already active');
  res.json({
    settings: after,
    notified,
    message: newlyLive.length
      ? `Activated for ${targets.join(' and ')}. ${Object.entries(notified).map(([k, n]) => `${n} ${k}${n === 1 ? '' : 's'}`).join(' and ')} notified in the app.`
      : 'Already active - nothing changed.',
  });
}

export async function deactivate(req: Request, res: Response) {
  const { audience } = deactivateInput.parse(req.body);
  const before = snapshot(await getSettings());
  const set: Record<string, unknown> = { updatedBy: req.user!._id };
  if (audience === 'all') set.enabled = false;
  else set[`${audience}.active`] = false;
  await SubscriptionSettings.updateOne({ _id: 'global' }, { $set: set }, { upsert: true });
  invalidateSettings();
  const after = snapshot(await getSettings());
  await audit(req, 'deactivate', audience, before, after);
  res.json({ settings: after, message: audience === 'all' ? 'Subscriptions switched OFF for everyone. Normal access restored; prices, plans and history are kept.' : `${audience === 'buyer' ? 'Buyer' : 'Seller'} subscriptions switched OFF. Prices and history are kept.` });
}

export async function subscribers(req: Request, res: Response) {
  const q = listQuery.parse(req.query);
  const filter: Record<string, unknown> = {};
  const now = new Date();
  if (q.audience !== 'all') filter.audience = q.audience;
  if (q.status === 'active') Object.assign(filter, { paymentStatus: 'paid', expiresAt: { $gt: now } });
  else if (q.status === 'expired') Object.assign(filter, { paymentStatus: 'paid', expiresAt: { $lte: now } });
  else if (q.status === 'pending') Object.assign(filter, { paymentStatus: 'pending' });
  else if (q.status === 'unpaid') Object.assign(filter, { paymentStatus: { $in: ['unpaid', 'failed'] } });
  else if (q.status === 'cancelled') filter.status = 'cancelled';
  if (q.q) {
    const users = await User.find({ $or: [{ username: new RegExp(escapeRegex(q.q), 'i') }, { email: new RegExp(escapeRegex(q.q), 'i') }] }, '_id').limit(200).lean();
    filter.user = { $in: users.map((u) => u._id) };
  }
  const per = 25;
  const [rows, total] = await Promise.all([
    UserSubscription.find(filter).sort({ createdAt: -1 }).skip((q.page - 1) * per).limit(per).populate('user', 'username email role').lean(),
    UserSubscription.countDocuments(filter),
  ]);
  res.json({ subscriptions: rows.map(subOut), page: q.page, pages: Math.max(1, Math.ceil(total / per)), total });
}

export async function analytics(req: Request, res: Response) {
  const q = analyticsQuery.parse(req.query);
  const now = new Date();
  const to = q.to ? new Date(new Date(`${q.to}T00:00:00+03:00`).getTime() + DAY) : now;
  const from = q.from ? new Date(`${q.from}T00:00:00+03:00`) : new Date(to.getTime() - 365 * DAY);
  const aud = q.audience === 'all' ? {} : { audience: q.audience };

  const [activeBy, statusCounts, pendingTxns, revenue, trend, paidPerUser, buyers, sellers] = await Promise.all([
    UserSubscription.aggregate<{ _id: string; users: string[] }>([
      { $match: { ...aud, paymentStatus: 'paid', expiresAt: { $gt: now } } },
      { $group: { _id: '$audience', users: { $addToSet: '$user' } } },
    ]),
    UserSubscription.aggregate<{ _id: string; n: number }>([
      { $match: { ...aud, createdAt: { $gte: from, $lt: to } } },
      {
        $group: {
          _id: {
            $switch: {
              branches: [
                { case: { $and: [{ $eq: ['$paymentStatus', 'paid'] }, { $gt: ['$expiresAt', now] }] }, then: 'active' },
                { case: { $eq: ['$paymentStatus', 'paid'] }, then: 'expired' },
                { case: { $eq: ['$status', 'cancelled'] }, then: 'cancelled' },
                { case: { $eq: ['$paymentStatus', 'pending'] }, then: 'pending' },
              ],
              default: 'unpaid',
            },
          },
          n: { $sum: 1 },
        },
      },
    ]),
    SubscriptionTransaction.countDocuments({ ...aud, status: { $in: ['initiated', 'pending'] } }),
    // Only verified money counts.
    SubscriptionTransaction.aggregate<{ _id: string; v: number; n: number }>([
      { $match: { ...aud, status: 'success', verifiedAt: { $gte: from, $lt: to } } },
      { $group: { _id: '$audience', v: { $sum: '$amount' }, n: { $sum: 1 } } },
    ]),
    SubscriptionTransaction.aggregate<{ _id: { m: string; a: string }; v: number; n: number }>([
      { $match: { ...aud, status: 'success', verifiedAt: { $gte: from, $lt: to } } },
      { $group: { _id: { m: { $dateToString: { format: '%Y-%m', date: '$verifiedAt', timezone: 'Africa/Nairobi' } }, a: '$audience' }, v: { $sum: '$amount' }, n: { $sum: 1 } } },
      { $sort: { '_id.m': 1 } },
    ]),
    UserSubscription.aggregate<{ _id: unknown; n: number; firstEnd: Date }>([
      { $match: { ...aud, paymentStatus: 'paid' } },
      { $group: { _id: { u: '$user', a: '$audience' }, n: { $sum: 1 }, firstEnd: { $min: '$expiresAt' } } },
    ]),
    User.countDocuments({ role: { $in: rolesFor('buyer') }, isActive: true }),
    User.countDocuments({ role: { $in: rolesFor('seller') }, isActive: true }),
  ]);
  const activeUsers = (a: string) => activeBy.find((x) => x._id === a)?.users.length ?? 0;
  const rev = (a: string) => revenue.find((x) => x._id === a)?.v ?? 0;
  const counts = Object.fromEntries(['active', 'expired', 'pending', 'cancelled', 'unpaid'].map((k) => [k, statusCounts.find((s) => s._id === k)?.n ?? 0]));
  // Renewal rate: of the people whose first paid period has ended, how many paid again.
  const ended = paidPerUser.filter((p) => p.firstEnd && p.firstEnd <= now);
  const renewed = ended.filter((p) => p.n > 1);
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);
  const months = [...new Set(trend.map((t) => t._id.m))];
  res.set('Cache-Control', 'no-store').json({
    range: { from, to },
    subscribedBuyers: activeUsers('buyer'),
    subscribedSellers: activeUsers('seller'),
    counts,
    pendingPayments: pendingTxns,
    revenue: { total: rev('buyer') + rev('seller'), buyer: rev('buyer'), seller: rev('seller'), payments: revenue.reduce((a, r) => a + r.n, 0) },
    conversionRate: {
      buyer: pct(activeUsers('buyer'), buyers),
      seller: pct(activeUsers('seller'), sellers),
    },
    renewalRate: pct(renewed.length, ended.length),
    trend: months.map((m) => ({
      month: m,
      buyer: trend.find((t) => t._id.m === m && t._id.a === 'buyer')?.v ?? 0,
      seller: trend.find((t) => t._id.m === m && t._id.a === 'seller')?.v ?? 0,
      payments: trend.filter((t) => t._id.m === m).reduce((a, t) => a + t.n, 0),
    })),
  });
}

export async function auditLog(_req: Request, res: Response) {
  const rows = await SubscriptionAudit.find().sort({ createdAt: -1 }).limit(100).populate('admin', 'username').lean();
  res.json({
    entries: rows.map((r) => ({
      id: String(r._id), action: r.action, audience: r.audience || '', note: r.note || '', ip: r.ip || '', createdAt: r.createdAt,
      admin: (r.admin as unknown as { username?: string } | null)?.username || '', before: r.before ?? null, after: r.after ?? null,
    })),
  });
}

/**
 * An administrator records a payment made outside the STK flow (for example
 * to the paybill while online payment is not set up). The admin has checked
 * the transaction on the M-Pesa statement; the code can only be used once.
 */
export async function recordManualPayment(req: Request, res: Response) {
  const body = manualInput.parse(req.body);
  const user = await User.findOne({ username: new RegExp(`^${escapeRegex(body.username)}$`, 'i') });
  if (!user) throw notFound('No user with that username.');
  const audience = audienceOf(user.role);
  if (!audience) throw badRequest('Only buyers (customers) and sellers (farmers) have subscriptions.');
  const plan = (await getSettings())[audience];
  if (!(plan.price > 0)) throw badRequest(`Set and save the ${audience} price first.`);
  if (await SubscriptionTransaction.exists({ mpesaReceipt: body.receipt })) throw badRequest(`M-Pesa code ${body.receipt} has already been used for a subscription.`);
  const sub = await UserSubscription.create({ user: user._id, audience, planName: plan.planName, price: plan.price, currency: 'KES', durationDays: plan.durationDays, status: 'pending', paymentStatus: 'pending' });
  const txn = await SubscriptionTransaction.create({ user: user._id, subscription: sub._id, audience, amount: plan.price, method: 'manual', status: 'pending', recordedBy: req.user!._id });
  try {
    await completePayment(txn._id, { receipt: body.receipt, resultDesc: `Recorded by ${req.user!.username}` });
  } catch (err) {
    await SubscriptionTransaction.deleteOne({ _id: txn._id });
    await UserSubscription.deleteOne({ _id: sub._id });
    if ((err as { code?: number }).code === 11000) throw badRequest(`M-Pesa code ${body.receipt} has already been used for a subscription.`);
    throw err;
  }
  const done = await UserSubscription.findById(sub._id).lean();
  await audit(req, 'manual_payment', 'user', null, { user: user.username, audience, receipt: body.receipt, amount: plan.price, expiresAt: done?.expiresAt }, body.note);
  res.status(201).json({ message: `${user.username}'s ${audience} subscription is active until ${done?.expiresAt?.toDateString()}.` });
}
