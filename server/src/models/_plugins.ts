import { Schema } from 'mongoose';

/**
 * Shared JSON shape for every model.
 *
 * Documents that carry a public number (products, orders, sales, blog posts)
 * expose it as `id`, so URLs like /product/12 keep working exactly as they did
 * under the old SQL ids (and stay indexed by Google). Everything else exposes
 * its ObjectId string as `id`. `_id`, `__v` and secrets never leave the API.
 */
export function jsonShape(schema: Schema, hidden: string[] = []): void {
  schema.set('toJSON', {
    virtuals: false,
    versionKey: false,
    transform(_doc, ret: Record<string, unknown>) {
      ret.id = ret.num ?? (ret._id ? String(ret._id) : undefined);
      if (ret.num !== undefined) ret.oid = String(ret._id);
      delete ret._id;
      delete ret.num;
      delete ret.legacyId;
      for (const key of hidden) delete ret[key];
      return ret;
    },
  });
}
