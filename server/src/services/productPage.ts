import type { Types } from 'mongoose';
import { Review } from '../models/misc.js';
import { Product } from '../models/Product.js';
import { PUBLIC_USER_FIELDS } from '../models/User.js';
import { productCard, reviewOut } from '../utils/serialize.js';
import { ttlCache } from './pageCache.js';
import { alsoBought } from './recommendations.js';
import { ensureStarterReviews } from './starterReviews.js';

export type ProductPublic = {
  productId: Types.ObjectId;
  payload: {
    product: ReturnType<typeof productCard>;
    reviews: ReturnType<typeof reviewOut>[];
    avgRating: number;
    reviewCount: number;
    related: Array<{ id: number; name: string; price: number; image: string }>;
    relatedBasis: 'purchases' | 'similar';
  };
};

const cache = ttlCache<ProductPublic | null>(60_000);

async function load(num: number): Promise<ProductPublic | null> {
  const product = await Product.findOne({ num, status: 'approved' }).populate('farmer', PUBLIC_USER_FIELDS).lean();
  if (!product) return null;
  // Reviews and "also bought" in parallel: each is a round trip to the database.
  const reviewsQuery = () => Review.find({ product: product._id }).sort({ createdAt: -1 }).limit(100).populate('user', PUBLIC_USER_FIELDS).lean();
  let [reviews, related] = await Promise.all([
    reviewsQuery(),
    alsoBought(product, 4).catch(() => ({ items: [], basedOnPurchases: false })),
  ]);
  // Only a product with no reviews at all needs its starter reviews (rare).
  if (!reviews.length && (await ensureStarterReviews(product)) > 0) reviews = await reviewsQuery();
  const avg = reviews.length ? reviews.reduce((a, r) => a + r.rating, 0) / reviews.length : 0;
  return {
    productId: product._id,
    payload: {
      product: productCard(product),
      reviews: reviews.map(reviewOut),
      avgRating: Math.round(avg * 10) / 10,
      reviewCount: reviews.length,
      // 'Customers also bought' when purchase history exists, otherwise similar products.
      related: related.items.map((p) => ({ id: p.num as number, name: p.name as string, price: p.price as number, image: (p.image as string) || '' })),
      relatedBasis: related.basedOnPurchases ? 'purchases' : 'similar',
    },
  };
}

/** The part of a product page that is the same for every visitor (cached 60 s). */
export function productPublic(num: number): Promise<ProductPublic | null> {
  return cache.get(String(num), () => load(num), (v) => v !== null);
}
