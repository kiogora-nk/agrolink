import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { jsonShape } from './_plugins.js';

export const ROLES = ['customer', 'farmer', 'cashier', 'admin', 'chief_admin'] as const;
export type Role = (typeof ROLES)[number];

const userSchema = new Schema(
  {
    username: { type: String, required: true, trim: true, maxlength: 80 },
    // Stored lower-cased so "Mary@x.com" and "mary@x.com" are one account.
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 120 },
    phone: { type: String, trim: true, maxlength: 20 },
    passwordHash: { type: String },
    role: { type: String, enum: ROLES, default: 'customer' },
    avatar: { type: String, maxlength: 500 },
    bio: { type: String, maxlength: 2000 },
    location: { type: String, maxlength: 120 },
    verified: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    // Earned official ID for chief admins; unique when present.
    batchNumber: { type: String, trim: true, uppercase: true, maxlength: 20 },
    lastLogin: { type: Date },
    // Bumped on password change / suspension so existing sessions die.
    tokenVersion: { type: Number, default: 0 },
    // Marks the fixed starter-reviewer accounts (never log in).
    system: { type: Boolean, default: false },
    legacyId: { type: Number },
  },
  { timestamps: true },
);

userSchema.index({ username: 1 }, { unique: true });
userSchema.index({ email: 1 }, { unique: true });
userSchema.index({ phone: 1 });
userSchema.index({ role: 1, isActive: 1 });
userSchema.index({ createdAt: -1 });
userSchema.index(
  { batchNumber: 1 },
  { unique: true, partialFilterExpression: { batchNumber: { $type: 'string' } } },
);
userSchema.index({ legacyId: 1 }, { unique: true, partialFilterExpression: { legacyId: { $type: 'number' } } });

jsonShape(userSchema, ['passwordHash', 'tokenVersion', 'system']);

export type UserAttrs = InferSchemaType<typeof userSchema>;
export type UserDoc = HydratedDocument<UserAttrs>;
export const User = model('User', userSchema);

export const isAdmin = (role?: string | null) => role === 'admin' || role === 'chief_admin';
export const isChief = (role?: string | null) => role === 'chief_admin';
export const canManageProducts = (role?: string | null) => role === 'farmer' || isAdmin(role);
export const canUsePos = (role?: string | null) => role === 'cashier' || isAdmin(role);
export const canManagePos = (role?: string | null) => isAdmin(role);

/** The public, non-sensitive view of a user embedded in other payloads. */
export const PUBLIC_USER_FIELDS = 'username verified avatar role batchNumber location';
