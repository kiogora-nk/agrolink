import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { jsonShape } from './_plugins.js';

export const ORDER_STATUSES = ['pending', 'confirmed', 'delivered', 'cancelled'] as const;

const orderSchema = new Schema(
  {
    num: { type: Number, required: true },
    orderNumber: { type: String },
    receiptNumber: { type: String },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    product: { type: Schema.Types.ObjectId, ref: 'Product' },
    // Snapshot taken at order time: the receipt keeps showing what was bought
    // even if the product is later renamed, re-priced or removed.
    productName: { type: String },
    productNum: { type: Number },
    unitPrice: { type: Number },
    quantity: { type: Number, default: 1, min: 1 },
    totalPrice: { type: Number, default: 0 },
    status: { type: String, enum: ORDER_STATUSES, default: 'pending' },
    deliveryAddress: { type: String, maxlength: 500 },
    deliveryPhone: { type: String, maxlength: 20 },
    notes: { type: String, maxlength: 2000 },
    // One-shot token from the order form: a double-tap, refresh or retry
    // cannot create a second order because this index rejects the insert.
    idempotencyKey: { type: String, maxlength: 64 },
    deliveredAt: { type: Date },
  },
  { timestamps: true },
);

orderSchema.index({ num: 1 }, { unique: true });
orderSchema.index({ receiptNumber: 1 }, { unique: true, partialFilterExpression: { receiptNumber: { $type: 'string' } } });
orderSchema.index({ idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } });
orderSchema.index({ user: 1, createdAt: -1 });
orderSchema.index({ status: 1, createdAt: -1 });
orderSchema.index({ product: 1, user: 1 });
orderSchema.index({ createdAt: -1 });

jsonShape(orderSchema);

export type OrderAttrs = InferSchemaType<typeof orderSchema>;
export type OrderDoc = HydratedDocument<OrderAttrs>;
export const Order = model('Order', orderSchema);
