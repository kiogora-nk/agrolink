import { Schema, model, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { jsonShape } from './_plugins.js';

/**
 * Subscriptions for buyers (customers) and sellers (farmers).
 *
 * Everything is driven by ONE settings document that the chief admin edits.
 * It is created OFF: no prices are shown, nothing is enforced and the
 * marketplace behaves exactly as before until the chief admin switches it on.
 */
export const SUB_AUDIENCES = ['buyer', 'seller'] as const;
export type SubAudience = (typeof SUB_AUDIENCES)[number];
export const SUB_STATUSES = ['pending', 'active', 'expired', 'cancelled'] as const;
export const SUB_PAYMENT_STATUSES = ['unpaid', 'pending', 'paid', 'failed'] as const;
export const SUB_TXN_STATUSES = ['initiated', 'pending', 'success', 'failed', 'cancelled'] as const;

const ref = (name: string) => ({ type: Schema.Types.ObjectId, ref: name });

/** One plan per audience, embedded in the settings document. */
const planSchema = new Schema(
  {
    // Is this audience switched on (only matters while the master switch is on)?
    active: { type: Boolean, default: false },
    activatedAt: Date,
    planName: { type: String, maxlength: 80 },
    description: { type: String, maxlength: 1000, default: '' },
    benefits: { type: [String], default: [] },
    price: { type: Number, min: 0, default: 0 },
    currency: { type: String, enum: ['KES'], default: 'KES' },
    durationDays: { type: Number, min: 1, max: 730, default: 30 },
    // Days after activation (or after a subscription expires) before access is limited.
    gracePeriodDays: { type: Number, min: 0, max: 90, default: 7 },
    // Remind subscribers this many days before expiry (0 = no reminder).
    renewalReminderDays: { type: Number, min: 0, max: 30, default: 3 },
    // block: covered actions are refused without an active subscription.
    // notify: users only see the notice; nothing is refused.
    enforcement: { type: String, enum: ['block', 'notify'], default: 'block' },
  },
  { _id: false },
);

const settingsSchema = new Schema(
  {
    _id: { type: String, default: 'global' },
    enabled: { type: Boolean, default: false }, // master switch
    buyer: { type: planSchema, default: () => ({ planName: 'BioFresh Buyer Access' }) },
    seller: { type: planSchema, default: () => ({ planName: 'BioFresh Seller Access' }) },
    updatedBy: ref('User'),
  },
  { timestamps: true },
);
jsonShape(settingsSchema);
export type SubscriptionSettingsAttrs = InferSchemaType<typeof settingsSchema>;
export const SubscriptionSettings = model('SubscriptionSettings', settingsSchema);

/** Every change to the settings: who, what, before/after (keeps price history). */
const auditSchema = new Schema(
  {
    admin: { ...ref('User'), required: true },
    action: { type: String, required: true, maxlength: 60 },
    audience: { type: String, enum: ['buyer', 'seller', 'both', 'all', 'user'] },
    before: Schema.Types.Mixed,
    after: Schema.Types.Mixed,
    ip: { type: String, maxlength: 64 },
    note: { type: String, maxlength: 500 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
auditSchema.index({ createdAt: -1 });
jsonShape(auditSchema);
export const SubscriptionAudit = model('SubscriptionAudit', auditSchema);

/** One subscription period for one user (a renewal is a new row). */
const userSubscriptionSchema = new Schema(
  {
    user: { ...ref('User'), required: true },
    audience: { type: String, enum: SUB_AUDIENCES, required: true },
    // Copied from the plan at checkout, so history shows what was actually bought.
    planName: { type: String, maxlength: 80 },
    price: { type: Number, required: true, min: 0 },
    currency: { type: String, default: 'KES' },
    durationDays: { type: Number, required: true },
    status: { type: String, enum: SUB_STATUSES, default: 'pending' },
    paymentStatus: { type: String, enum: SUB_PAYMENT_STATUSES, default: 'unpaid' },
    startAt: Date,
    expiresAt: Date,
    paymentReference: { type: String, maxlength: 40 },
    remindedAt: Date,
    expiredNoticeAt: Date,
  },
  { timestamps: true },
);
userSubscriptionSchema.index({ user: 1, audience: 1, createdAt: -1 });
userSubscriptionSchema.index({ status: 1, expiresAt: 1 });
jsonShape(userSubscriptionSchema);
export type UserSubscriptionDoc = HydratedDocument<InferSchemaType<typeof userSubscriptionSchema>>;
export const UserSubscription = model('UserSubscription', userSubscriptionSchema);

/** A payment attempt. Only a server-verified success ever activates anything. */
const txnSchema = new Schema(
  {
    user: { ...ref('User'), required: true },
    subscription: { ...ref('UserSubscription'), required: true },
    audience: { type: String, enum: SUB_AUDIENCES, required: true },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: 'KES' },
    method: { type: String, enum: ['mpesa', 'manual'], required: true },
    phone: { type: String, maxlength: 20 },
    status: { type: String, enum: SUB_TXN_STATUSES, default: 'initiated' },
    // M-Pesa (Daraja STK push) identifiers.
    merchantRequestId: { type: String, maxlength: 80 },
    checkoutRequestId: { type: String, maxlength: 80 },
    mpesaReceipt: { type: String, maxlength: 40 },
    resultCode: { type: String, maxlength: 10 },
    resultDesc: { type: String, maxlength: 300 },
    verifiedAt: Date,
    // Manual entries: which admin recorded the payment.
    recordedBy: ref('User'),
    idempotencyKey: { type: String, maxlength: 64 },
  },
  { timestamps: true },
);
txnSchema.index({ checkoutRequestId: 1 }, { unique: true, partialFilterExpression: { checkoutRequestId: { $type: 'string' } } });
// A real M-Pesa receipt can only ever pay for one subscription.
txnSchema.index({ mpesaReceipt: 1 }, { unique: true, partialFilterExpression: { mpesaReceipt: { $type: 'string' } } });
txnSchema.index({ idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } });
txnSchema.index({ user: 1, createdAt: -1 });
txnSchema.index({ status: 1, verifiedAt: -1 });
jsonShape(txnSchema);
export const SubscriptionTransaction = model('SubscriptionTransaction', txnSchema);
