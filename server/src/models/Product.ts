import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { jsonShape } from './_plugins.js';

export const PRODUCT_CATEGORIES = ['fruits', 'seedlings', 'vegetables', 'grains', 'dairy', 'livestock'] as const;
export const PRODUCT_STATUSES = ['pending', 'approved', 'rejected'] as const;

const productSchema = new Schema(
  {
    num: { type: Number, required: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, default: '', maxlength: 5000 },
    price: { type: Number, required: true, min: 0 },
    category: { type: String, trim: true, maxlength: 50 },
    subCategory: { type: String, trim: true, maxlength: 50 },
    organic: { type: Boolean, default: false },
    image: { type: String, maxlength: 500 },
    stock: { type: Number, default: 0, min: 0 },
    farmer: { type: Schema.Types.ObjectId, ref: 'User' },
    status: { type: String, enum: PRODUCT_STATUSES, default: 'approved' },
    featured: { type: Boolean, default: false },
    views: { type: Number, default: 0 },
  },
  { timestamps: true },
);

productSchema.index({ num: 1 }, { unique: true });
// Listing (status + newest first), category filter, featured strip, seller page.
productSchema.index({ status: 1, createdAt: -1 });
productSchema.index({ status: 1, category: 1, createdAt: -1 });
productSchema.index({ status: 1, featured: 1, createdAt: -1 });
productSchema.index({ farmer: 1, status: 1 });
productSchema.index({ status: 1, name: 1 });

jsonShape(productSchema);

export type ProductAttrs = InferSchemaType<typeof productSchema>;
export type ProductDoc = HydratedDocument<ProductAttrs>;
export const Product = model('Product', productSchema);
