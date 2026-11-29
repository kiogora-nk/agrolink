import { Types } from 'mongoose';
import { Order } from '../models/Order.js';
import { Product } from '../models/Product.js';
import { Sale } from '../models/Sale.js';

/**
 * Product recommendations from the shop's own sales history - no paid AI
 * service, no tracking cookies.
 *
 * "Customers also bought" scores every other product by how often it was
 * bought together with this one:
 *   - in the same POS sale (strongest signal: one basket)       weight 3
 *   - by the same online customer (any of their orders)          weight 1
 * Ties and gaps are filled with the same sub-category, then the same
 * category, then the best sellers / most viewed. Only approved, in-stock
 * products are ever suggested.
 *
 * "Recommended for you" blends the "also bought" lists of everything the
 * visitor recently viewed (sent by the browser) and, when signed in, every
 * product they have ordered, then fills from their favourite categories.
 */
const CARD = 'num name description price category subCategory image stock organic featured status farmer createdAt';
const TTL = 10 * 60_000;
const cache = new Map<string, { at: number; value: unknown }>();

async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.value as T;
  const value = await load();
  if (cache.size > 2000) cache.delete(cache.keys().next().value as string);
  cache.set(key, { at: Date.now(), value });
  return value;
}

export function clearRecommendationCache() {
  cache.clear();
}

type Scores = Map<string, number>;
const add = (s: Scores, id: unknown, w: number) => s.set(String(id), (s.get(String(id)) || 0) + w);

/** Co-purchase scores for one product (product _id -> score). */
async function coPurchase(productId: Types.ObjectId): Promise<Scores> {
  return cached(`co:${productId}`, async () => {
    const scores: Scores = new Map();
    const [basket, buyers] = await Promise.all([
      Sale.aggregate<{ _id: Types.ObjectId; n: number }>([
        { $match: { status: 'completed', 'items.product': productId } },
        { $sort: { createdAt: -1 } },
        { $limit: 2000 },
        { $unwind: '$items' },
        { $match: { 'items.product': { $ne: productId } } },
        { $group: { _id: '$items.product', n: { $sum: 1 } } },
      ]),
      Order.distinct('user', { product: productId, status: { $ne: 'cancelled' } }),
    ]);
    for (const b of basket) add(scores, b._id, 3 * b.n);
    if (buyers.length) {
      const together = await Order.aggregate<{ _id: Types.ObjectId; n: number }>([
        { $match: { user: { $in: buyers.slice(0, 2000) }, product: { $ne: productId }, status: { $ne: 'cancelled' } } },
        // Count each customer once per product, so one bulk buyer can't dominate.
        { $group: { _id: { p: '$product', u: '$user' } } },
        { $group: { _id: '$_id.p', n: { $sum: 1 } } },
      ]);
      for (const t of together) add(scores, t._id, t.n);
    }
    return scores;
  });
}

/** Best sellers (orders + POS units) blended with views, for filling gaps. */
async function popular(): Promise<Scores> {
  return cached('popular', async () => {
    const since = new Date(Date.now() - 180 * 86400_000);
    const [orders, sales, viewed] = await Promise.all([
      Order.aggregate<{ _id: Types.ObjectId; n: number }>([
        { $match: { createdAt: { $gte: since }, status: { $ne: 'cancelled' } } },
        { $group: { _id: '$product', n: { $sum: 1 } } },
      ]),
      Sale.aggregate<{ _id: Types.ObjectId; n: number }>([
        { $match: { createdAt: { $gte: since }, status: 'completed' } },
        { $unwind: '$items' },
        { $group: { _id: '$items.product', n: { $sum: '$items.quantity' } } },
      ]),
      Product.find({ status: 'approved' }, '_id views').sort({ views: -1 }).limit(200).lean(),
    ]);
    const s: Scores = new Map();
    for (const o of orders) add(s, o._id, 2 * o.n);
    for (const x of sales) add(s, x._id, x.n);
    for (const v of viewed) add(s, v._id, Math.log10(1 + (v.views || 0)));
    return s;
  });
}

type Lean = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Turn scores into approved, in-stock product cards, filled up to `limit`. */
async function pick(scores: Scores, exclude: Set<string>, limit: number, fill: { category?: string[]; subCategory?: string[] }) {
  const ranked = [...scores.entries()].filter(([id]) => !exclude.has(id)).sort((a, b) => b[1] - a[1]).slice(0, 60).map(([id]) => id);
  const out: Lean[] = [];
  const seen = new Set(exclude);
  const take = (docs: Lean[]) => {
    for (const d of docs) {
      if (out.length >= limit) return;
      const id = String(d._id);
      if (seen.has(id)) continue;
      seen.add(id);
      out.push(d);
    }
  };
  const base = { status: 'approved' as const, stock: { $gt: 0 } };
  if (ranked.length) {
    const docs = await Product.find({ ...base, _id: { $in: ranked.map((r) => new Types.ObjectId(r)) } }, CARD).populate('farmer', 'username verified').lean();
    const byId = new Map(docs.map((d) => [String(d._id), d]));
    take(ranked.map((r) => byId.get(r)).filter(Boolean) as Lean[]);
  }
  const notSeen = () => ({ _id: { $nin: [...seen].map((s) => new Types.ObjectId(s)) } });
  if (out.length < limit && fill.subCategory?.length) {
    take(await Product.find({ ...base, ...notSeen(), subCategory: { $in: fill.subCategory } }, CARD).sort({ featured: -1, views: -1 }).limit(limit).populate('farmer', 'username verified').lean());
  }
  if (out.length < limit && fill.category?.length) {
    take(await Product.find({ ...base, ...notSeen(), category: { $in: fill.category } }, CARD).sort({ featured: -1, views: -1 }).limit(limit).populate('farmer', 'username verified').lean());
  }
  if (out.length < limit) {
    const pop = [...(await popular()).entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id).filter((id) => !seen.has(id)).slice(0, limit * 2);
    if (pop.length) {
      const docs = await Product.find({ ...base, _id: { $in: pop.map((p) => new Types.ObjectId(p)) } }, CARD).populate('farmer', 'username verified').lean();
      const byId = new Map(docs.map((d) => [String(d._id), d]));
      take(pop.map((p) => byId.get(p)).filter(Boolean) as Lean[]);
    }
  }
  if (out.length < limit) {
    take(await Product.find({ ...base, ...notSeen() }, CARD).sort({ featured: -1, createdAt: -1 }).limit(limit).populate('farmer', 'username verified').lean());
  }
  return out;
}

/** "Customers also bought" for a product page. */
export async function alsoBought(product: { _id: Types.ObjectId; category?: string | null; subCategory?: string | null }, limit = 4) {
  const scores = await coPurchase(product._id);
  const items = await pick(scores, new Set([String(product._id)]), limit, {
    subCategory: product.subCategory ? [product.subCategory] : [],
    category: product.category ? [product.category] : [],
  });
  return { items, basedOnPurchases: [...scores.keys()].length > 0 };
}

/** Personal suggestions from recently viewed products and order history. */
export async function forVisitor(input: { seenNums: number[]; userId?: Types.ObjectId | null; limit?: number; excludeNum?: number }) {
  const limit = input.limit ?? 8;
  const [seen, ordered] = await Promise.all([
    input.seenNums.length ? Product.find({ num: { $in: input.seenNums.slice(0, 12) } }, '_id num category subCategory').lean() : [],
    input.userId ? Order.find({ user: input.userId, status: { $ne: 'cancelled' } }, 'product').sort({ createdAt: -1 }).limit(30).lean() : [],
  ]);
  const anchors = new Map<string, number>(); // product _id -> weight
  // Most recently viewed first: earlier entries weigh more.
  seen.sort((a, b) => input.seenNums.indexOf(a.num) - input.seenNums.indexOf(b.num)).forEach((p, i) => anchors.set(String(p._id), Math.max(1, 3 - i * 0.25)));
  for (const o of ordered) if (o.product) anchors.set(String(o.product), (anchors.get(String(o.product)) || 0) + 2);

  const scores: Scores = new Map();
  for (const [id, w] of [...anchors.entries()].slice(0, 15)) {
    const co = await coPurchase(new Types.ObjectId(id));
    for (const [pid, s] of co) add(scores, pid, s * w);
  }
  const categories = [...new Set(seen.map((s) => s.category).filter(Boolean) as string[])];
  const subCategories = [...new Set(seen.map((s) => s.subCategory).filter(Boolean) as string[])];
  // Never suggest the product the visitor is looking at right now.
  const exclude = new Set(seen.filter((s) => s.num === input.excludeNum).map((s) => String(s._id)));
  if (input.excludeNum && !exclude.size) {
    const cur = await Product.findOne({ num: input.excludeNum }, '_id').lean();
    if (cur) exclude.add(String(cur._id));
  }
  const items = await pick(scores, exclude, limit, { subCategory: subCategories, category: categories });
  return { items, personalised: anchors.size > 0 };
}
