import { Schema, model } from 'mongoose';
import { jsonShape } from './_plugins.js';

/**
 * Permissions given to a configurable role (admin, staff, cashier).
 * The chief admin role is not stored: it always has every permission.
 * Rows are created with safe defaults the first time they are read.
 */
const rolePermissionsSchema = new Schema(
  {
    _id: { type: String }, // the role key, e.g. 'admin'
    permissions: { type: [String], default: [] },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
jsonShape(rolePermissionsSchema);
export const RolePermissions = model('RolePermissions', rolePermissionsSchema);

/**
 * Append-only record of sensitive actions and security events.
 * There is no API to edit or delete entries, and the model itself refuses
 * updates and deletes so a code path cannot quietly rewrite history.
 */
const auditLogSchema = new Schema(
  {
    actor: { type: Schema.Types.ObjectId, ref: 'User' },
    actorName: { type: String, maxlength: 80 },
    actorRole: { type: String, maxlength: 20 },
    action: { type: String, required: true, maxlength: 60 },
    category: { type: String, enum: ['admin', 'security', 'auth'], default: 'admin' },
    targetType: { type: String, maxlength: 30 },
    targetId: { type: String, maxlength: 64 },
    targetLabel: { type: String, maxlength: 120 },
    before: Schema.Types.Mixed,
    after: Schema.Types.Mixed,
    status: { type: String, enum: ['success', 'failure'], default: 'success' },
    message: { type: String, maxlength: 300 },
    ip: { type: String, maxlength: 64 },
    userAgent: { type: String, maxlength: 200 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ actor: 1, createdAt: -1 });
auditLogSchema.index({ targetType: 1, targetId: 1, createdAt: -1 });
auditLogSchema.index({ category: 1, createdAt: -1 });
auditLogSchema.index({ action: 1, createdAt: -1 });

const immutable = function () {
  throw new Error('Audit log entries cannot be changed or deleted.');
};
for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'findOneAndDelete'] as const) {
  auditLogSchema.pre(op, immutable);
}
auditLogSchema.pre('save', function () {
  if (!this.isNew) throw new Error('Audit log entries cannot be changed.');
});
jsonShape(auditLogSchema);
export const AuditLog = model('AuditLog', auditLogSchema);
