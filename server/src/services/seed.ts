import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { Counter, SiteContent } from '../models/misc.js';
import { Product } from '../models/Product.js';
import { User } from '../models/User.js';
import { CONTENT_DEFAULTS } from './content.js';
import { nextNum } from './counters.js';
import { hashPassword, randomToken } from './password.js';
import { ensureStarterReviews } from './starterReviews.js';

/**
 * First-run seed for a brand-new, EMPTY database only (a fresh install or a
 * local dev database). It never touches a database that already has users -
 * unlike the Flask app, which re-created `admin / Admin@2025` whenever that
 * account was missing.
 *
 * The chief admin password comes from SEED_ADMIN_PASSWORD; if unset a random
 * one is generated and printed once to the log.
 */
export async function seedIfEmpty(): Promise<void> {
  if (!env.SEED_ON_EMPTY) return;
  if ((await User.estimatedDocumentCount()) > 0) {
    await ensureContentDefaults();
    return;
  }
  const adminPassword = env.SEED_ADMIN_PASSWORD || randomToken(12);
  const admin = await User.create({
    username: 'admin',
    email: 'admin@biofarmfruits.co.ke',
    passwordHash: await hashPassword(adminPassword),
    role: 'chief_admin',
    verified: true,
  });
  const farmer = await User.create({
    username: 'biofarm_farmer',
    email: 'farm@biofarmfruits.co.ke',
    passwordHash: await hashPassword(randomToken(12)),
    role: 'farmer',
    verified: true,
  });
  logger.warn(
    { username: admin.username, password: env.SEED_ADMIN_PASSWORD ? '(from SEED_ADMIN_PASSWORD)' : adminPassword },
    'Seeded empty database with a chief admin account - change this password after first login',
  );
  if ((await Product.estimatedDocumentCount()) === 0) {
    const items: Array<[string, string, number, string, boolean, number, boolean]> = [
      ['Dragon Fruit Red', 'Sweet red dragon fruit with high antioxidants. Perfect for fresh eating.', 680, 'fruits', true, 50, true],
      ['Dragon Fruit White', 'Crisp white dragon fruit with mild sweet flavor. Great for salads.', 620, 'fruits', true, 45, true],
      ['Hass Avocado Seedlings', 'Premium Hass avocado seedlings. Disease-free and high-yield variety.', 300, 'seedlings', false, 100, true],
      ['Dragon Fruit Seedlings', 'Healthy dragon fruit cuttings ready for planting.', 200, 'seedlings', false, 150, true],
      ['Hass Avocado Fruit', 'Creamy Hass avocados. Rich in healthy fats.', 180, 'fruits', true, 30, false],
      ['Fuerte Avocado Fruit', 'Smooth green Fuerte avocados. Great for restaurants.', 150, 'fruits', false, 25, false],
      ['Purple Dragon Fruit', 'Purple dragon fruit variety with vivid flesh.', 720, 'fruits', true, 20, false],
      ['Soursop', 'Fresh soursop fruits for juice processors and wellness markets.', 260, 'fruits', true, 15, false],
    ];
    for (const [name, description, price, category, organic, stock, featured] of items) {
      // No stock photos: a product without a real picture shows the neutral placeholder.
      const p = await Product.create({ num: await nextNum('product'), name, description, price, category, organic, stock, featured, farmer: farmer._id, status: 'approved' });
      await ensureStarterReviews(p);
    }
  }
  await ensureContentDefaults();
}

async function ensureContentDefaults() {
  const ops = Object.entries(CONTENT_DEFAULTS).map(([key, value]) => ({
    updateOne: { filter: { key }, update: { $setOnInsert: { key, value } }, upsert: true },
  }));
  await SiteContent.bulkWrite(ops, { ordered: false });
  // Make sure counters exist so the first insert never collides.
  for (const name of ['product', 'order', 'sale', 'blog']) {
    await Counter.updateOne({ _id: name }, { $setOnInsert: { seq: 0 } }, { upsert: true });
  }
}
