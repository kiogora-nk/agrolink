import type { Request, Response } from 'express';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { BlogPost, ContactMessage, DiseaseDetection, Review, TrainingSession } from '../models/misc.js';
import { Order } from '../models/Order.js';
import { Product } from '../models/Product.js';
import { User, PUBLIC_USER_FIELDS } from '../models/User.js';
import { company, socialLinks } from '../services/company.js';
import { CONTENT_DEFAULTS, contentMap, contentValue } from '../services/content.js';
import * as cropAi from '../services/cropAi.js';
import * as climate from '../services/climate.js';
import { sendEmailInBackground } from '../services/email.js';
import { cloudinaryConfig, legacyFile, saveUploadedImage, thumbName, uploadsBucket } from '../services/images.js';
import { adminEmails, notifyAdmins } from '../services/notify.js';
import { alsoBought, forVisitor } from '../services/recommendations.js';
import { ensureStarterReviews } from '../services/starterReviews.js';
import { notFound, intParam } from '../utils/http.js';
import { blogCard, productCard, reviewOut, userRef } from '../utils/serialize.js';
import { containsRegex } from '../utils/text.js';
import * as v from '../validators/index.js';

const PER_PAGE = 12;
const CARD_FIELDS = 'num name description price category subCategory image stock organic featured status farmer createdAt updatedAt';
const shortDesc = <T extends { description: string }>(p: T, n = 160) => ({ ...p, description: p.description.slice(0, n) });

/** Public site configuration: company details, links, editable copy. */
/** Public site configuration payload (also embedded in each page's HTML). */
export async function configPayload() {
  const c = company();
  const content = await contentMap().catch(() => ({}) as Record<string, string | null>);
  const merged: Record<string, string> = {};
  for (const key of Object.keys(CONTENT_DEFAULTS)) merged[key] = contentValue(content, key);
  return {
    company: { name: c.name, phone: c.phone, phoneAlt: c.phoneAlt, whatsapp: c.whatsapp, whatsappAlt: c.whatsappAlt, email: c.email, address: c.address },
    social: socialLinks(),
    content: merged,
    cloudinaryCloud: cloudinaryConfig()?.cloudName || '',
    cfBeaconToken: env.CF_BEACON_TOKEN,
    visionEnabled: cropAi.visionEnabled(),
  };
}

export async function config(_req: Request, res: Response) {
  res.set('Cache-Control', 'public, max-age=60');
  res.json(await configPayload());
}

/**
 * The config as a JSON data block for the page <head>. It is not executable
 * (so the strict CSP allows it): the React app reads it before its first
 * render, so the hero copy never changes - and shifts the page - after load.
 */
export async function configScript(): Promise<string> {
  const json = JSON.stringify(await configPayload()).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
  return `<script type="application/json" id="bf-config">${json}</script>`;
}

export async function home(_req: Request, res: Response) {
  const approved = { status: 'approved' as const };
  const [latest, featured, reviews, content, heroCandidates] = await Promise.all([
    Product.find(approved, CARD_FIELDS).sort({ createdAt: -1 }).limit(8).populate('farmer', PUBLIC_USER_FIELDS).lean(),
    Product.find({ ...approved, featured: true }, CARD_FIELDS).sort({ createdAt: -1 }).limit(8).populate('farmer', PUBLIC_USER_FIELDS).lean(),
    // Testimonials are decoration: if they fail the homepage still renders.
    Review.find({}, 'rating comment verifiedPurchase starter createdAt user product')
      .sort({ createdAt: -1 })
      .limit(6)
      .populate('user', PUBLIC_USER_FIELDS)
      .populate('product', 'num name')
      .lean()
      .catch((err) => {
        logger.warn({ err: err.message }, 'Homepage reviews unavailable');
        return [];
      }),
    contentMap(),
    Product.find({ ...approved, image: { $nin: [null, ''] } }, 'name image')
      .sort({ featured: -1, createdAt: -1 })
      .limit(4)
      .lean()
      .catch(() => []),
  ]);
  // Hero tiles: CMS-picked images first, then real product photos.
  const heroTiles: Array<{ image: string; alt: string }> = [];
  for (let slot = 1; slot <= 4; slot++) {
    const image = content[`hero_image_${slot}`];
    if (image) heroTiles.push({ image, alt: content[`hero_image_${slot}_alt`] || 'BioFarm produce' });
  }
  for (const p of heroCandidates) {
    if (heroTiles.length >= 4) break;
    heroTiles.push({ image: p.image as string, alt: p.name });
  }
  res.set('Cache-Control', 'public, max-age=30');
  res.json({
    products: latest.map((p) => shortDesc(productCard(p), 90)),
    featured: featured.map((p) => shortDesc(productCard(p), 90)),
    reviews: reviews.map(reviewOut).filter((r) => r.user),
    heroTiles,
  });
}

export async function listProducts(req: Request, res: Response) {
  const q = v.productListSchema.parse(req.query);
  const filter: Record<string, unknown> = { status: 'approved' };
  if (q.category && q.category !== 'all') filter.category = q.category;
  if (q.search) {
    const rx = containsRegex(q.search);
    filter.$or = [{ name: rx }, { description: rx }];
  }
  const [items, total, categories] = await Promise.all([
    Product.find(filter, CARD_FIELDS)
      .sort({ createdAt: -1 })
      .skip((q.page - 1) * PER_PAGE)
      .limit(PER_PAGE)
      .populate('farmer', PUBLIC_USER_FIELDS)
      .lean(),
    Product.countDocuments(filter),
    Product.distinct('category', { status: 'approved' }),
  ]);
  res.set('Cache-Control', 'public, max-age=30');
  res.json({
    products: items.map((p) => shortDesc(productCard(p))),
    page: q.page,
    pages: Math.max(1, Math.ceil(total / PER_PAGE)),
    total,
    perPage: PER_PAGE,
    categories: (categories.filter(Boolean) as string[]).sort(),
  });
}

export async function productDetail(req: Request, res: Response) {
  const num = intParam(req.params.id);
  const product = await Product.findOneAndUpdate({ num, status: 'approved' }, { $inc: { views: 1 } }, { returnDocument: 'after' })
    .populate('farmer', PUBLIC_USER_FIELDS)
    .lean();
  if (!product) throw notFound('That product is not available.');
  await ensureStarterReviews(product);
  const [reviews, related, mine] = await Promise.all([
    Review.find({ product: product._id }).sort({ createdAt: -1 }).limit(100).populate('user', PUBLIC_USER_FIELDS).lean(),
    alsoBought(product, 4).catch(() => ({ items: [], basedOnPurchases: false })),
    req.user ? Review.findOne({ product: product._id, user: req.user._id }, 'rating comment').lean() : null,
  ]);
  const avg = reviews.length ? reviews.reduce((a, r) => a + r.rating, 0) / reviews.length : 0;
  res.set('Cache-Control', 'private, no-cache');
  res.json({
    product: productCard(product),
    reviews: reviews.map(reviewOut),
    avgRating: Math.round(avg * 10) / 10,
    reviewCount: reviews.length,
    // 'Customers also bought' when purchase history exists, otherwise similar products.
    related: related.items.map((p) => ({ id: p.num, name: p.name, price: p.price, image: p.image || '' })),
    relatedBasis: related.basedOnPurchases ? 'purchases' : 'similar',
    myReview: mine ? { rating: mine.rating, comment: mine.comment || '' } : null,
  });
}

export async function addReview(req: Request, res: Response) {
  const num = intParam(req.params.id);
  const body = v.reviewSchema.parse(req.body);
  const product = await Product.findOne({ num }, '_id').lean();
  if (!product) throw notFound('That product is not available.');
  // Verified purchase = any order of this product that was not cancelled.
  const isBuyer = Boolean(await Order.exists({ user: req.user!._id, product: product._id, status: { $ne: 'cancelled' } }));
  const result = await Review.findOneAndUpdate(
    { product: product._id, user: req.user!._id },
    { $set: { rating: body.rating, comment: body.comment || '', verifiedPurchase: isBuyer, starter: false } },
    { upsert: true, returnDocument: 'after', includeResultMetadata: true },
  );
  const updated = Boolean(result.lastErrorObject?.updatedExisting);
  res.status(updated ? 200 : 201).json({ message: updated ? 'Review updated!' : 'Review added!' });
}

export async function blogList(_req: Request, res: Response) {
  const posts = await BlogPost.find({ published: true }, 'num title slug body image published createdAt updatedAt')
    .sort({ createdAt: -1 })
    .limit(200)
    .lean();
  res.set('Cache-Control', 'public, max-age=60');
  res.json({ posts: posts.map((p) => blogCard(p, 160)) });
}

export async function blogPost(req: Request, res: Response) {
  const post = await BlogPost.findOne({ slug: String(req.params.slug), published: true }).populate('author', 'username').lean();
  if (!post) throw notFound('That article was not found.');
  res.set('Cache-Control', 'public, max-age=60');
  res.json({ post: { ...blogCard(post, 0), body: post.body || '' } });
}

export async function publicProfile(req: Request, res: Response) {
  const user = await User.findOne({ username: String(req.params.username) }, `${PUBLIC_USER_FIELDS} bio createdAt`).lean();
  if (!user) throw notFound('That profile does not exist.');
  const [products, reviews] = await Promise.all([
    Product.find({ farmer: user._id, status: 'approved' }, 'num name price image').sort({ createdAt: -1 }).limit(60).lean(),
    Review.find({ user: user._id }).sort({ createdAt: -1 }).limit(10).populate('product', 'num name').lean(),
  ]);
  res.json({
    user: { ...userRef(user), bio: user.bio || '', createdAt: user.createdAt },
    products: products.map((p) => ({ id: p.num, name: p.name, price: p.price, image: p.image || '' })),
    reviews: reviews.map(reviewOut),
  });
}

export async function bookTraining(req: Request, res: Response) {
  const body = v.trainingSchema.parse(req.body);
  await TrainingSession.create({ ...body, user: req.user?._id });
  void notifyAdmins('New training request', `${body.name} (${body.phone}) booked: ${body.sessionType}.`, 'training');
  res.status(201).json({ message: 'Training session booked! We will contact you within 24 hours.' });
}

export async function sendContact(req: Request, res: Response) {
  const body = v.contactSchema.parse(req.body);
  const msg = await ContactMessage.create({ ...body, subject: body.subject || 'General Inquiry', user: req.user?._id });
  // The message is saved; alerting admins must never turn this into a failure.
  void (async () => {
    await notifyAdmins(
      'New contact message',
      `${body.name} (${body.email || body.phone || 'no contact'}) sent: ${msg.subject}`,
      'message',
    );
    sendEmailInBackground({
      subject: `New contact message: ${msg.subject}`,
      to: await adminEmails(),
      text:
        `A new message has arrived through the contact form.\n\n` +
        `From: ${body.name}\nEmail: ${body.email}\nPhone: ${body.phone || '-'}\n` +
        `Account: ${req.user?.username || 'guest'}\n\n${body.message}\n\n` +
        `Reply from the admin panel: /admin/messages/${msg._id}`,
    });
  })().catch(() => undefined);
  res.status(201).json({ message: 'Your message has been sent! We will respond within 24 hours.' });
}

export async function diagnose(req: Request, res: Response) {
  const body = v.diseaseSchema.parse(req.body);
  const saved = await saveUploadedImage(req.file);
  let result = saved ? await cropAi.predictFromImage(saved.data, saved.mimetype, body.cropType) : null;
  result ??= cropAi.predict(body.symptoms, body.cropType);
  await DiseaseDetection.create({
    user: req.user?._id,
    cropType: body.cropType,
    symptoms: body.symptoms,
    diagnosis: result.disease,
    treatment: result.treatment,
    confidence: result.confidence,
    image: saved?.ref,
  });
  res.status(201).json({
    cropType: body.cropType,
    symptoms: body.symptoms,
    diagnosis: result.disease,
    treatment: result.treatment,
    confidence: result.confidence,
    source: result.label === 'vision' ? 'image' : 'symptoms',
  });
}

export async function recentScans(req: Request, res: Response) {
  if (!req.user) return res.json({ scans: [] });
  const scans = await DiseaseDetection.find({ user: req.user._id }, 'cropType symptoms diagnosis confidence createdAt')
    .sort({ createdAt: -1 })
    .limit(5)
    .lean();
  res.json({
    scans: scans.map((s) => ({
      id: String(s._id),
      cropType: s.cropType,
      symptoms: s.symptoms,
      diagnosis: s.diagnosis,
      confidence: s.confidence ?? 0,
      createdAt: s.createdAt,
    })),
  });
}

export async function climateForecast(req: Request, res: Response) {
  const q = v.climateSchema.parse(req.query);
  let place: { name: string; country: string };
  let data;
  if (q.lat !== undefined && q.lon !== undefined) {
    place = { name: 'Your location', country: '' };
    data = await climate.forecast(q.lat, q.lon);
  } else {
    const found = await climate.geocode(q.location!);
    place = { name: found.name, country: found.country };
    data = await climate.forecast(found.latitude, found.longitude);
  }
  res.set('Cache-Control', 'public, max-age=600');
  res.json({ place, ...data });
}

/** Serve an image stored in GridFS (or a legacy local file in development). */
export async function serveUpload(req: Request, res: Response) {
  const filename = String(req.params.filename);
  if (!/^[A-Za-z0-9._-]{1,120}$/.test(filename)) throw notFound();
  const wantThumb = req.query.size === 'thumb';
  const bucket = uploadsBucket();
  let files = wantThumb ? await bucket.find({ filename: thumbName(filename) }).limit(1).toArray() : [];
  if (!files.length) files = await bucket.find({ filename }).limit(1).toArray();
  const cacheHeader = 'public, max-age=31536000, immutable';
  if (files.length) {
    const file = files[0];
    const type = (file.metadata as { contentType?: string } | undefined)?.contentType || 'image/jpeg';
    res.set({
      'Content-Type': type.startsWith('image/') ? type : 'image/jpeg',
      'Content-Length': String(file.length),
      'Cache-Control': cacheHeader,
      ETag: `"${file._id}"`,
      'X-Content-Type-Options': 'nosniff',
    });
    if (req.get('if-none-match') === `"${file._id}"`) return res.status(304).end();
    bucket
      .openDownloadStream(file._id)
      .on('error', () => res.destroy())
      .pipe(res);
    return;
  }
  const local = legacyFile(filename);
  if (local) {
    res.set('Cache-Control', cacheHeader);
    return res.sendFile(local);
  }
  throw notFound();
}

/**
 * Personal suggestions: ?seen=12,5,9 (recently viewed, newest first, kept on
 * the visitor's device) plus, when signed in, their order history.
 */
export async function recommendations(req: Request, res: Response) {
  const seenNums = String(req.query.seen || '')
    .split(',')
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0)
    .slice(0, 12);
  const excludeNum = Number(req.query.exclude) || undefined;
  const limit = Math.min(12, Math.max(1, Number(req.query.limit) || 8));
  const { items, personalised } = await forVisitor({ seenNums, userId: req.user?._id ?? null, limit, excludeNum });
  res.set('Cache-Control', 'private, max-age=60');
  res.json({ products: items.map((p) => shortDesc(productCard(p), 90)), personalised });
}
