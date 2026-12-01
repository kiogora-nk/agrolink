import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { jsonShape } from './_plugins.js';

export const POS_PAYMENT_METHODS = ['cash', 'mpesa'] as const;
// Cash is confirmed when the cashier takes it; M-Pesa waits for an admin.
export const POS_PENDING_METHODS = ['mpesa'];

/**
 * Sale lines are embedded: they are only ever read with their sale, never on
 * their own, and the name/price are copies taken at the moment of sale so the
 * receipt stays a faithful historical record.
 */
const saleItemSchema = new Schema(
  {
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    productNum: { type: Number },
    productName: { type: String, required: true },
    unitPrice: { type: Number, required: true },
    quantity: { type: Number, required: true, min: 1 },
    lineTotal: { type: Number, required: true },
  },
  { _id: false },
);

const saleSchema = new Schema(
  {
    num: { type: Number, required: true },
    saleNumber: { type: String },
    cashier: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    customerName: { type: String, maxlength: 120 },
    customerPhone: { type: String, maxlength: 20 },
    subtotal: { type: Number, required: true, default: 0 },
    total: { type: Number, required: true, default: 0 },
    paymentMethod: { type: String, enum: POS_PAYMENT_METHODS, default: 'cash' },
    paymentStatus: { type: String, enum: ['pending', 'confirmed', 'failed'], default: 'pending' },
    paymentReference: { type: String, maxlength: 40 },
    // Cash handling at the counter: what the customer handed over and the change.
    amountTendered: { type: Number, min: 0 },
    changeGiven: { type: Number, min: 0 },
    status: { type: String, enum: ['completed', 'voided'], default: 'completed' },
    notes: { type: String, maxlength: 500 },
    idempotencyKey: { type: String, maxlength: 64 },
    items: { type: [saleItemSchema], default: [] },
    confirmedAt: Date,
    confirmedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    voidedAt: Date,
    voidedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    voidReason: { type: String, maxlength: 500 },
  },
  { timestamps: true },
);

saleSchema.index({ num: 1 }, { unique: true });
saleSchema.index({ idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } });
saleSchema.index({ createdAt: -1, status: 1 });
saleSchema.index({ cashier: 1, createdAt: -1 });
saleSchema.index({ paymentReference: 1 }, { partialFilterExpression: { paymentReference: { $type: 'string' } } });

jsonShape(saleSchema);

export type SaleAttrs = InferSchemaType<typeof saleSchema>;
export type SaleDoc = HydratedDocument<SaleAttrs>;
export const Sale = model('Sale', saleSchema);

/** Append-only stock ledger: every POS stock change is traceable. */
const stockMovementSchema = new Schema(
  {
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    change: { type: Number, required: true },
    reason: { type: String, enum: ['sale', 'void', 'adjustment', 'restock'], required: true },
    sale: { type: Schema.Types.ObjectId, ref: 'Sale' },
    user: { type: Schema.Types.ObjectId, ref: 'User' },
    balanceAfter: Number,
    note: { type: String, maxlength: 200 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
stockMovementSchema.index({ product: 1, createdAt: -1 });
stockMovementSchema.index({ sale: 1 });
jsonShape(stockMovementSchema);
export const StockMovement = model('StockMovement', stockMovementSchema);
