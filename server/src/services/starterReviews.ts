import { Review } from '../models/misc.js';
import { User } from '../models/User.js';
import { hashPassword, randomToken } from './password.js';
import { logger } from '../config/logger.js';
import type { Types } from 'mongoose';

/**
 * Agreed behaviour carried over from the Flask app: no product launches with
 * an empty reviews section. Approved products with no reviews get starter
 * reviews from fixed reviewer accounts. They are flagged `starter` so they
 * stay out of rating structured data (Google forbids marking up reviews the
 * business wrote itself).
 */
export const STARTER_REVIEWERS: Array<[string, string]> = [
  ['Mary Wanjiku', 'Nairobi, Kenya'],
  ['James Otieno', 'Kisumu, Kenya'],
  ['Peter Akenga', 'Eldoret, Kenya'],
  ['Carol Njambi', 'Nyeri, Kenya'],
  ['David Mutua', 'Machakos, Kenya'],
  ['Aisha Hassan', 'Mombasa, Kenya'],
];

const FRUIT: Array<[number, string]> = [
  [5, 'The {name} arrived fresh and well packed. Quality was exactly as described — will definitely order again.'],
  [4, 'Good {name}, ripened perfectly and tasted great. Delivery was quick.'],
  [5, 'Lovely {name}, my whole family enjoyed it. Very happy with the service.'],
];
const SEEDLING: Array<[number, string]> = [
  [5, 'The {name} were healthy with strong roots. All of mine are thriving weeks after planting.'],
  [4, 'Good quality {name}. The planting guidance that came along was helpful.'],
  [5, 'Very happy with these {name} — a great start for my orchard.'],
];

export async function starterReviewer(username: string, location: string) {
  const existing = await User.findOne({ username });
  if (existing) return existing;
  try {
    return await User.create({
      username,
      email: `${username.toLowerCase().replace(/ /g, '.')}@example.com`,
      passwordHash: await hashPassword(randomToken(16)),
      role: 'customer',
      verified: true,
      bio: 'BioFarm Fruits customer.',
      location,
      system: true,
    });
  } catch {
    // Lost a creation race: the other request made it.
    return User.findOne({ username });
  }
}

/** Seed starter reviews onto a product that has none. Safe to repeat. */
export async function ensureStarterReviews(product: { _id: Types.ObjectId; name: string; category?: string | null }): Promise<number> {
  try {
    if (await Review.exists({ product: product._id })) return 0;
    const templates = product.category === 'seedlings' ? SEEDLING : FRUIT;
    let added = 0;
    for (let i = 0; i < templates.length; i++) {
      const [name, location] = STARTER_REVIEWERS[i];
      const user = await starterReviewer(name, location);
      if (!user) continue;
      const [rating, comment] = templates[i];
      const res = await Review.updateOne(
        { product: product._id, user: user._id },
        {
          $setOnInsert: {
            rating,
            comment: comment.replace('{name}', product.name),
            verifiedPurchase: true,
            starter: true,
          },
        },
        { upsert: true },
      );
      added += res.upsertedCount;
    }
    return added;
  } catch (err) {
    logger.warn({ err: (err as Error).message }, 'Starter reviews skipped');
    return 0;
  }
}
