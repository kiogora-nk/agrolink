import type { NextFunction, Request, Response } from 'express';
import type { ClientSession, Types } from 'mongoose';
import { logger } from '../config/logger.js';
import { dbReady } from '../config/db.js';
import { Notification } from '../models/misc.js';
import {
  SubscriptionSettings,
  SubscriptionTransaction,
  UserSubscription,
  type SubAudience,
} from '../models/Subscription.js';
import { User, type Role } from '../models/User.js';
import { HttpError } from '../utils/http.js';
import { mpesaConfigured, stkQuery } from './mpesa.js';
import { withTxn } from './txn.js';

const DAY = 86400000;

export type Plan = {
  active: boolean;
  activatedAt?: Date | null;
  planName?: string | null;
  description?: string | null;
  benefits: string[];
  price: number;
  currency: string;
  durationDays: number;
  gracePeriodDays: number;
  renewalReminderDays: number;
  enforcement: 'block' | 'notify';
};
export type Settings = { enabled: boolean; buyer: Plan; seller: Plan; updatedAt?: Date; updatedBy?: unknown };

// ------------------------------------------------------------ settings cache
// Read on every protected request, so it is cached briefly. Saving settings
// clears the cache at once, so switching on/off needs no restart or redeploy.
let cache: { value: Settings; at: number } | null = null;
const CACHE_MS = 15_000;

export function invalidateSettings() {
  cache = null;
}

export async function getSettings(): Promise<Settings> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  let doc = await SubscriptionSettings.findById('global').lean();
  if (!doc) {
    // First run: create the default, everything OFF.
    await SubscriptionSettings.updateOne({ _id: 'global' }, { $setOnInsert: { _id: 'global' } }, { upsert: true });
    doc = await SubscriptionSettings.findById('global').lean();
  }
  const value = doc as unknown as Settings;
  cache = { value, at: Date.now() };
  return value;
}

/** Buyers are customers; sellers are farmers. Staff are never charged. */
export function audienceOf(role?: string | null): SubAudience | null {
  if (role === 'customer') return 'buyer';
  if (role === 'farmer') return 'seller';
  return null;
}
export const rolesFor = (a: SubAudience): Role[] => (a === 'buyer' ? ['customer'] : ['farmer']);

/** The plan in force for an audience, or null while it is off. */
export function livePlan(s: Settings, audience: SubAudience | null): Plan | null {
  if (!audience || !s.enabled) return null;
  const plan = s[audience];
  return plan?.active ? plan : null;
}

export type Access = {
  audience: SubAudience | null;
  required: boolean; // a live plan applies to this user
  active: boolean; // they hold a paid, unexpired subscription
  blocked: boolean; // covered actions are refused right now
  graceUntil: Date | null;
  expiresAt: Date | null;
  plan: Plan | null;
};

export async function accessFor(user: { _id: Types.ObjectId | string; role?: string | null }, now = new Date()): Promise<Access> {
  const audience = audienceOf(user.role);
  const plan = livePlan(await getSettings(), audience);
  if (!audience || !plan) return { audience, required: false, active: false, blocked: false, graceUntil: null, expiresAt: null, plan: null };
  const current = await UserSubscription.findOne({ user: user._id, audience, paymentStatus: 'paid', expiresAt: { $gt: now } }).sort({ expiresAt: -1 }).lean();
  if (current) return { audience, required: true, active: true, blocked: false, graceUntil: null, expiresAt: current.expiresAt ?? null, plan };
  const lastPaid = await UserSubscription.findOne({ user: user._id, audience, paymentStatus: 'paid' }).sort({ expiresAt: -1 }).lean();
  const graceMs = (plan.gracePeriodDays ?? 0) * DAY;
  const from = Math.max(plan.activatedAt ? new Date(plan.activatedAt).getTime() : now.getTime(), lastPaid?.expiresAt ? lastPaid.expiresAt.getTime() : 0);
  const graceUntil = new Date(from + graceMs);
  const blocked = plan.enforcement === 'block' && now >= graceUntil;
  return { audience, required: true, active: false, blocked, graceUntil, expiresAt: lastPaid?.expiresAt ?? null, plan };
}

/**
 * Central backend enforcement for actions a subscription covers. While the
 * feature is off (or the plan for the user's group is off) this is a no-op.
 * Never used on login, profile, support, notifications or the subscription
 * pages themselves.
 */
export function requireSubscription(action: string) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      if (!req.user) return next();
      const a = await accessFor(req.user);
      if (!a.blocked) return next();
      const who = a.audience === 'seller' ? 'Seller' : 'Buyer';
      next(new HttpError(402, `${who} subscription required to ${action}. Open your dashboard to subscribe or renew.`, 'subscription_required', { audience: a.audience }));
    } catch (err) {
      next(err);
    }
  };
}

// ------------------------------------------------------------ payments
/**
 * The single place a subscription becomes active. Called only after the
 * payment was verified server-side (Safaricom STK Query) or recorded by an
 * administrator. The conditional status flip makes a second call (duplicate
 * callback, poll racing the callback) a harmless no-op.
 */
export async function completePayment(txnId: Types.ObjectId | string, proof: { receipt?: string; resultDesc?: string }): Promise<'activated' | 'already'> {
  return withTxn(async (session?: ClientSession) => {
    const txn = await SubscriptionTransaction.findOneAndUpdate(
      { _id: txnId, status: { $in: ['initiated', 'pending'] } },
      { $set: { status: 'success', verifiedAt: new Date(), resultCode: '0', ...(proof.receipt ? { mpesaReceipt: proof.receipt } : {}), ...(proof.resultDesc ? { resultDesc: proof.resultDesc } : {}) } },
      { returnDocument: 'after', session },
    );
    if (!txn) return 'already' as const;
    const sub = await UserSubscription.findById(txn.subscription).session(session ?? null);
    if (!sub) throw new Error('subscription row missing for transaction');
    const now = new Date();
    // Renewing early extends from the current expiry, so no paid day is lost.
    const running = await UserSubscription.findOne({ user: sub.user, audience: sub.audience, paymentStatus: 'paid', expiresAt: { $gt: now }, _id: { $ne: sub._id } })
      .sort({ expiresAt: -1 }).session(session ?? null).lean();
    const start = running?.expiresAt && running.expiresAt > now ? running.expiresAt : now;
    sub.status = 'active';
    sub.paymentStatus = 'paid';
    sub.startAt = start;
    sub.expiresAt = new Date(start.getTime() + sub.durationDays * DAY);
    sub.paymentReference = txn.mpesaReceipt || proof.receipt || sub.paymentReference;
    await sub.save({ session });
    await Notification.create(
      [{ user: sub.user, type: 'subscription', title: 'Subscription payment confirmed', message: `Thank you! Your ${sub.planName || 'subscription'} is active until ${sub.expiresAt.toDateString()}.${sub.paymentReference ? ` Receipt: ${sub.paymentReference}.` : ''}` }],
      { session },
    );
    return 'activated' as const;
  });
}

export async function failPayment(txnId: Types.ObjectId | string, code: string, desc: string, status: 'failed' | 'cancelled' = 'failed') {
  const txn = await SubscriptionTransaction.findOneAndUpdate(
    { _id: txnId, status: { $in: ['initiated', 'pending'] } },
    { $set: { status, resultCode: code.slice(0, 10), resultDesc: desc.slice(0, 300) } },
    { returnDocument: 'after' },
  );
  if (!txn) return;
  await UserSubscription.updateOne({ _id: txn.subscription, paymentStatus: { $ne: 'paid' } }, { $set: { paymentStatus: 'failed', status: 'cancelled' } });
}

/** Ask Safaricom about a pending push and settle it. Never throws. */
export async function reconcileTxn(txn: { _id: Types.ObjectId; checkoutRequestId?: string | null; amount: number }): Promise<string> {
  if (!txn.checkoutRequestId || !mpesaConfigured()) return 'pending';
  try {
    const r = await stkQuery(txn.checkoutRequestId);
    if (r.state === 'paid') return completePayment(txn._id, { resultDesc: r.resultDesc });
    if (r.state === 'failed') {
      await failPayment(txn._id, r.resultCode || '', r.resultDesc || 'Payment not completed', r.resultCode === '1032' ? 'cancelled' : 'failed');
      return 'failed';
    }
  } catch (err) {
    logger.warn({ err: (err as Error).message, txn: String(txn._id) }, 'M-Pesa status check failed');
  }
  return 'pending';
}

// ------------------------------------------------------------ announcements
export const ANNOUNCE = {
  buyer: 'BioFresh marketplace update: Buyer subscriptions are now active. Visit your dashboard to view the subscription details and access marketplace services.',
  seller: 'BioFresh marketplace update: Seller subscriptions are now active. Visit your dashboard to view the subscription details and activate your seller access.',
};

/** In-app notice to every active user in the group. Returns how many were told. */
export async function announce(audience: SubAudience): Promise<number> {
  const users = await User.find({ role: { $in: rolesFor(audience) }, isActive: true }, '_id').lean();
  for (let i = 0; i < users.length; i += 500) {
    await Notification.insertMany(
      users.slice(i, i + 500).map((u) => ({ user: u._id, type: 'subscription', title: `${audience === 'buyer' ? 'Buyer' : 'Seller'} subscriptions are now active`, message: ANNOUNCE[audience] })),
      { ordered: false },
    );
  }
  return users.length;
}

// ------------------------------------------------------------ hourly upkeep
/** Expire finished periods, send renewal reminders, settle stuck payments. */
export async function subscriptionTick(now = new Date()): Promise<void> {
  if (!dbReady()) return;
  try {
    const ended = await UserSubscription.find({ status: 'active', expiresAt: { $lte: now } }).limit(500);
    for (const s of ended) {
      s.status = 'expired';
      if (!s.expiredNoticeAt) {
        s.expiredNoticeAt = now;
        await Notification.create({ user: s.user, type: 'subscription', title: 'Subscription expired', message: `Your ${s.planName || 'subscription'} has expired. Open your dashboard to renew.` });
      }
      await s.save();
    }
    const settings = await getSettings();
    for (const audience of ['buyer', 'seller'] as const) {
      const plan = livePlan(settings, audience);
      if (!plan || !plan.renewalReminderDays) continue;
      const soon = await UserSubscription.find({
        audience, status: 'active', remindedAt: null,
        expiresAt: { $gt: now, $lte: new Date(now.getTime() + plan.renewalReminderDays * DAY) },
      }).limit(500);
      for (const s of soon) {
        // No reminder if they have already renewed (a later paid period exists).
        const later = await UserSubscription.exists({ user: s.user, audience, paymentStatus: 'paid', expiresAt: { $gt: s.expiresAt } });
        s.remindedAt = now;
        await s.save();
        if (!later) {
          await Notification.create({ user: s.user, type: 'subscription', title: 'Subscription renewal reminder', message: `Your ${s.planName || 'subscription'} expires on ${s.expiresAt!.toDateString()}. Renew from your dashboard to keep access.` });
        }
      }
    }
    // Payments Safaricom never called back about.
    const stuck = await SubscriptionTransaction.find({ method: 'mpesa', status: { $in: ['initiated', 'pending'] }, createdAt: { $lte: new Date(now.getTime() - 2 * 60000) } }).limit(20).lean();
    for (const t of stuck) {
      const r = await reconcileTxn(t);
      if (r === 'pending' && t.createdAt && now.getTime() - new Date(t.createdAt).getTime() > DAY) {
        await failPayment(t._id, 'timeout', 'No confirmation from M-Pesa within 24 hours', 'cancelled');
      }
    }
  } catch (err) {
    logger.error({ err: (err as Error).message }, 'Subscription upkeep failed');
  }
}
