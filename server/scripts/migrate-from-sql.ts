/**
 * One-time migration: Flask/SQLAlchemy database (Neon Postgres or SQLite)
 * -> MongoDB, for the MERN rewrite.
 *
 *   npx tsx scripts/migrate-from-sql.ts --source postgres            (dry run)
 *   npx tsx scripts/migrate-from-sql.ts --source postgres --apply
 *   npx tsx scripts/migrate-from-sql.ts --source sqlite:../instance/biofarm.db --apply
 *
 * Environment:
 *   SOURCE_DATABASE_URL  Postgres URL of the OLD database (falls back to
 *                        NEON_DATABASE_URL, then DATABASE_URL)
 *   MONGODB_URI          the NEW database (MongoDB Atlas)
 *   CLOUDINARY_URL       optional: stored image bytes go to Cloudinary;
 *                        without it they go to MongoDB GridFS
 *
 * Safety:
 *   - The source is only ever READ. Nothing is deleted or changed there.
 *   - Step 1 writes a full JSON backup of every table (and every stored
 *     image file) to backups/<timestamp>/ before anything else happens.
 *   - Dry run by default: it maps and validates everything and prints what it
 *     would write. --apply writes.
 *   - Re-runnable: rows are upserted by their old id, so a second run
 *     updates instead of duplicating.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import mongoose, { Types } from 'mongoose';
import pg from 'pg';
import { connectDb } from '../src/config/db.js';
import {
  BlogPost,
  ContactMessage,
  DiseaseDetection,
  ErrorReport,
  Notification,
  PasswordResetRequest,
  Review,
  SiteContent,
  TrainingSession,
} from '../src/models/misc.js';
import { Order } from '../src/models/Order.js';
import { Product } from '../src/models/Product.js';
import { Sale, StockMovement } from '../src/models/Sale.js';
import { User } from '../src/models/User.js';
import { bumpCounter } from '../src/services/counters.js';
import { cloudinaryEnabled, processImage, putGridFile, thumbName, uploadToCloudinary } from '../src/services/images.js';
import { STARTER_REVIEWERS } from '../src/services/starterReviews.js';

type Row = Record<string, unknown>;
const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const sourceArg = args[args.indexOf('--source') + 1] || 'postgres';
const TABLES = [
  'users', 'products', 'orders', 'sales', 'sale_items', 'stock_movements', 'contact_messages', 'training_sessions',
  'reviews', 'notifications', 'uploaded_images', 'disease_detections', 'site_content', 'blog_posts', 'error_reports',
  'password_reset_requests',
];
const STARTER_NAMES = new Set([...STARTER_REVIEWERS.map(([n]) => n), 'biofarm_team']);

// --------------------------------------------------------------- reading
async function readSource(): Promise<Record<string, Row[]>> {
  const out: Record<string, Row[]> = {};
  if (sourceArg.startsWith('sqlite:')) {
    const file = path.resolve(sourceArg.slice('sqlite:'.length));
    const db = new DatabaseSync(file, { readOnly: true });
    const have = new Set((db.prepare("select name from sqlite_master where type='table'").all() as Row[]).map((r) => String(r.name)));
    for (const t of TABLES) out[t] = have.has(t) ? (db.prepare(`select * from "${t}" order by 1`).all() as Row[]) : [];
    db.close();
    return out;
  }
  const url = (process.env.SOURCE_DATABASE_URL || process.env.NEON_DATABASE_URL || process.env.DATABASE_URL || '')
    .replace(/^postgres(ql)?\+psycopg2?:\/\//, 'postgresql://')
    .replace(/^postgres:\/\//, 'postgresql://');
  if (!url.startsWith('postgresql://')) throw new Error('Set SOURCE_DATABASE_URL to the old Postgres database.');
  // "timestamp without time zone" columns hold UTC: parse them as UTC.
  pg.types.setTypeParser(1114, (v: string) => new Date(v.replace(' ', 'T') + 'Z'));
  const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 20000 });
  await client.connect();
  try {
    await client.query('BEGIN READ ONLY');
    const have = new Set((await client.query("select table_name from information_schema.tables where table_schema='public'")).rows.map((r) => r.table_name));
    for (const t of TABLES) out[t] = have.has(t) ? (await client.query(`select * from "${t}" order by 1`)).rows : [];
    await client.query('COMMIT');
  } finally {
    await client.end();
  }
  return out;
}

// --------------------------------------------------------------- helpers
const toDate = (v: unknown): Date | undefined => {
  if (v === null || v === undefined || v === '') return undefined;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? undefined : v;
  const s = String(v).trim();
  const iso = /[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s.replace(' ', 'T') : s.replace(' ', 'T') + 'Z';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? undefined : d;
};
const toBool = (v: unknown, fallback = false) => (v === null || v === undefined ? fallback : v === true || v === 1 || v === '1' || v === 't' || v === 'true');
const toNum = (v: unknown, fallback = 0) => (v === null || v === undefined || v === '' ? fallback : Number(v));
const str = (v: unknown) => (v === null || v === undefined ? undefined : String(v));
const strOrEmpty = (v: unknown) => str(v) ?? '';

function backup(data: Record<string, Row[]>): string {
  const dir = path.resolve('..', 'backups', `sql-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  fs.mkdirSync(path.join(dir, 'uploaded_images'), { recursive: true });
  for (const [table, rows] of Object.entries(data)) {
    const safe = rows.map((r) => {
      const copy: Row = { ...r };
      for (const k of ['data', 'thumb_data']) if (copy[k]) copy[k] = `<${(copy[k] as Buffer).length} bytes: see uploaded_images/>`;
      return copy;
    });
    fs.writeFileSync(path.join(dir, `${table}.json`), JSON.stringify(safe, null, 1));
  }
  for (const img of data.uploaded_images) {
    if (img.data) fs.writeFileSync(path.join(dir, 'uploaded_images', String(img.filename)), img.data as Buffer);
  }
  return dir;
}

// ------------------------------------------------------------------ main
async function main() {
  console.log(`Source: ${sourceArg.startsWith('sqlite:') ? sourceArg : 'postgres (SOURCE_DATABASE_URL)'}  Mode: ${APPLY ? 'APPLY' : 'dry run'}`);
  const data = await readSource();
  console.log('Source row counts:', Object.fromEntries(Object.entries(data).map(([t, r]) => [t, r.length])));
  const backupDir = backup(data);
  console.log(`Backup written to ${backupDir}`);

  const problems: string[] = [];
  const warn = (m: string) => problems.push(m);

  // -------- users: ids are pre-allocated so references can be resolved first
  const userId = new Map<number, Types.ObjectId>();
  const existingUsers = await (async () => {
    await connectDb();
    return User.find({ legacyId: { $ne: null } }, 'legacyId').lean();
  })();
  for (const u of existingUsers) userId.set(u.legacyId as number, u._id);
  const emails = new Map<string, number>();
  const userDocs = data.users.map((u) => {
    const id = toNum(u.id);
    const oid = userId.get(id) ?? new Types.ObjectId();
    userId.set(id, oid);
    let email = strOrEmpty(u.email).trim().toLowerCase();
    if (!email) email = `user${id}@missing.invalid`;
    if (emails.has(email)) {
      warn(`users ${emails.get(email)} and ${id} share email ${email} (case-insensitive); user ${id} keeps it as +dup${id}`);
      email = email.replace('@', `+dup${id}@`);
    }
    emails.set(email, id);
    return {
      _id: oid,
      legacyId: id,
      username: strOrEmpty(u.username).trim() || `user${id}`,
      email,
      phone: str(u.phone),
      passwordHash: str(u.password_hash),
      role: ['customer', 'farmer', 'cashier', 'admin', 'chief_admin'].includes(String(u.role)) ? String(u.role) : 'customer',
      avatar: str(u.avatar),
      bio: str(u.bio),
      location: str(u.location),
      verified: toBool(u.verified),
      isActive: toBool(u.is_active, true),
      batchNumber: str(u.batch_number)?.trim().toUpperCase() || undefined,
      lastLogin: toDate(u.last_login),
      system: STARTER_NAMES.has(String(u.username)),
      createdAt: toDate(u.created_at) ?? new Date(0),
    };
  });

  // -------- images: move stored bytes off the SQL database
  const imageRef = new Map<string, string>(); // "/uploads/<file>" -> new ref
  let imagesMoved = 0;
  for (const img of data.uploaded_images) {
    const filename = String(img.filename);
    if (!img.data) continue;
    const bytes = Buffer.from(img.data as Buffer);
    if (!APPLY) {
      imagesMoved++;
      continue;
    }
    try {
      if (cloudinaryEnabled()) {
        imageRef.set(`/uploads/${filename}`, await uploadToCloudinary(bytes, filename));
      } else {
        const type = String(img.mimetype || 'image/jpeg');
        await putGridFile(filename, bytes, type.startsWith('image/') ? type : 'image/jpeg', { width: img.width, height: img.height });
        const thumb = img.thumb_data
          ? Buffer.from(img.thumb_data as Buffer)
          : (await processImage(bytes, filename.split('.').pop() || 'jpg').catch(() => null))?.thumb;
        if (thumb) await putGridFile(thumbName(filename), thumb, 'image/jpeg', { thumbOf: filename });
      }
      imagesMoved++;
    } catch (err) {
      warn(`image ${filename} could not be moved: ${(err as Error).message}`);
    }
  }
  const mapImage = (v: unknown) => {
    const s = str(v)?.trim();
    if (!s) return undefined;
    const key = s.startsWith('/uploads/') ? s : !s.includes('/') && !s.includes(' ') && s.includes('.') ? `/uploads/${s}` : s;
    return imageRef.get(key) ?? key;
  };
  const storedFiles = new Set(data.uploaded_images.map((i) => `/uploads/${i.filename}`));

  // -------- products
  const productId = new Map<number, { oid: Types.ObjectId; name: string; price: number }>();
  const existingProducts = await Product.find({}, 'num').lean();
  const productOid = new Map(existingProducts.map((p) => [p.num, p._id]));
  const productDocs = data.products.map((p) => {
    const num = toNum(p.id);
    const oid = productOid.get(num) ?? new Types.ObjectId();
    productId.set(num, { oid, name: strOrEmpty(p.name), price: toNum(p.price) });
    const image = mapImage(p.image);
    if (image?.startsWith('/uploads/') && !storedFiles.has(image)) warn(`product ${num} image ${image} has no stored bytes (it was lost before migration)`);
    const farmer = p.farmer_id != null ? userId.get(toNum(p.farmer_id)) : undefined;
    if (p.farmer_id != null && !farmer) warn(`product ${num} references missing user ${p.farmer_id}`);
    return {
      _id: oid,
      num,
      name: strOrEmpty(p.name) || `Product ${num}`,
      description: strOrEmpty(p.description),
      price: Math.max(0, toNum(p.price)),
      category: str(p.category),
      subCategory: str(p.sub_category),
      organic: toBool(p.organic),
      image,
      stock: Math.max(0, toNum(p.stock)),
      farmer,
      status: ['pending', 'approved', 'rejected'].includes(String(p.status)) ? String(p.status) : 'approved',
      featured: toBool(p.featured),
      views: toNum(p.views),
      createdAt: toDate(p.created_at) ?? new Date(0),
      updatedAt: toDate(p.updated_at) ?? toDate(p.created_at) ?? new Date(0),
    };
  });

  // -------- orders
  const orderDocs = data.orders.flatMap((o) => {
    const num = toNum(o.id);
    const user = userId.get(toNum(o.user_id));
    if (!user) {
      warn(`order ${num} references missing user ${o.user_id}; skipped`);
      return [];
    }
    const prod = productId.get(toNum(o.product_id));
    if (!prod) warn(`order ${num} references missing product ${o.product_id}; kept with a name placeholder`);
    const qty = Math.max(1, toNum(o.quantity, 1));
    const total = toNum(o.total_price);
    return [{
      num,
      orderNumber: str(o.order_number) || `ORD-${String(num).padStart(5, '0')}`,
      receiptNumber: str(o.receipt_number),
      user,
      product: prod?.oid,
      productName: prod?.name || `Product #${o.product_id}`,
      productNum: toNum(o.product_id),
      unitPrice: Math.round((total / qty) * 100) / 100,
      quantity: qty,
      totalPrice: total,
      status: ['pending', 'confirmed', 'delivered', 'cancelled'].includes(String(o.status)) ? String(o.status) : 'pending',
      deliveryAddress: str(o.delivery_address),
      deliveryPhone: str(o.delivery_phone),
      notes: str(o.notes),
      idempotencyKey: str(o.idempotency_key),
      deliveredAt: toDate(o.delivered_at),
      createdAt: toDate(o.created_at) ?? new Date(0),
      updatedAt: toDate(o.delivered_at) ?? toDate(o.created_at) ?? new Date(0),
    }];
  });

  // -------- sales (items embedded) and stock ledger
  const itemsBySale = new Map<number, Row[]>();
  for (const it of data.sale_items) itemsBySale.set(toNum(it.sale_id), [...(itemsBySale.get(toNum(it.sale_id)) || []), it]);
  const saleOid = new Map<number, Types.ObjectId>();
  const existingSales = await Sale.find({}, 'num').lean();
  for (const s of existingSales) saleOid.set(s.num, s._id);
  const saleDocs = data.sales.flatMap((s) => {
    const num = toNum(s.id);
    const cashier = userId.get(toNum(s.cashier_id));
    if (!cashier) {
      warn(`sale ${num} references missing cashier ${s.cashier_id}; skipped`);
      return [];
    }
    const oid = saleOid.get(num) ?? new Types.ObjectId();
    saleOid.set(num, oid);
    return [{
      _id: oid,
      num,
      saleNumber: str(s.sale_number) || `POS-${num}`,
      cashier,
      customerName: str(s.customer_name),
      customerPhone: str(s.customer_phone),
      subtotal: toNum(s.subtotal),
      total: toNum(s.total),
      paymentMethod: String(s.payment_method) === 'mpesa' ? 'mpesa' : 'cash',
      paymentStatus: ['pending', 'confirmed', 'failed'].includes(String(s.payment_status)) ? String(s.payment_status) : 'pending',
      paymentReference: str(s.payment_reference),
      status: String(s.status) === 'voided' ? 'voided' : 'completed',
      notes: str(s.notes),
      idempotencyKey: str(s.idempotency_key),
      items: (itemsBySale.get(num) || []).flatMap((it) => {
        const prod = productId.get(toNum(it.product_id));
        return prod
          ? [{ product: prod.oid, productNum: toNum(it.product_id), productName: strOrEmpty(it.product_name), unitPrice: toNum(it.unit_price), quantity: Math.max(1, toNum(it.quantity, 1)), lineTotal: toNum(it.line_total) }]
          : [];
      }),
      confirmedAt: toDate(s.confirmed_at),
      confirmedBy: s.confirmed_by_id != null ? userId.get(toNum(s.confirmed_by_id)) : undefined,
      voidedAt: toDate(s.voided_at),
      voidedBy: s.voided_by_id != null ? userId.get(toNum(s.voided_by_id)) : undefined,
      voidReason: str(s.void_reason),
      createdAt: toDate(s.created_at) ?? new Date(0),
      updatedAt: toDate(s.voided_at) ?? toDate(s.confirmed_at) ?? toDate(s.created_at) ?? new Date(0),
    }];
  });

  const simple = <T>(rows: Row[], map: (r: Row) => T | null) => rows.map(map).filter(Boolean) as T[];
  const uid = (v: unknown) => (v === null || v === undefined ? undefined : userId.get(toNum(v)));
  const legacy = (table: string, r: Row) => ({ _id: new Types.ObjectId(legacyOid(table, toNum(r.id))) });

  const reviewDocs = simple(data.reviews, (r) => {
    const product = productId.get(toNum(r.product_id))?.oid;
    const user = uid(r.user_id);
    if (!product || !user) return null;
    const username = data.users.find((u) => toNum(u.id) === toNum(r.user_id))?.username;
    return { product, user, rating: Math.min(5, Math.max(1, toNum(r.rating, 5))), comment: str(r.comment), verifiedPurchase: toBool(r.verified_purchase), starter: STARTER_NAMES.has(String(username)), createdAt: toDate(r.created_at) ?? new Date(0) };
  });
  // The old app allowed duplicate (product,user) review rows; keep the newest.
  const reviewKey = new Map<string, (typeof reviewDocs)[number]>();
  for (const r of reviewDocs) {
    const k = `${r.product}:${r.user}`;
    const prev = reviewKey.get(k);
    if (!prev || prev.createdAt < r.createdAt) reviewKey.set(k, r);
  }
  if (reviewKey.size !== reviewDocs.length) warn(`${reviewDocs.length - reviewKey.size} duplicate review(s) (same user and product) merged to the newest`);

  const sets = {
    contact: simple(data.contact_messages, (m) => ({ ...legacy('contact_messages', m), user: uid(m.user_id), name: strOrEmpty(m.name) || 'Unknown', email: strOrEmpty(m.email) || 'unknown@missing.invalid', phone: str(m.phone), subject: str(m.subject), message: strOrEmpty(m.message) || '(empty)', read: toBool(m.read), replied: toBool(m.replied), replyMessage: str(m.reply_message), repliedAt: toDate(m.replied_at), createdAt: toDate(m.created_at) ?? new Date(0) })),
    training: simple(data.training_sessions, (t) => ({ ...legacy('training_sessions', t), user: uid(t.user_id), name: strOrEmpty(t.name) || 'Unknown', email: strOrEmpty(t.email) || 'unknown@missing.invalid', phone: strOrEmpty(t.phone) || '-', sessionType: str(t.session_type), preferredDate: toDate(t.preferred_date), preferredTime: str(t.preferred_time), message: str(t.message), status: ['pending', 'confirmed', 'completed'].includes(String(t.status)) ? String(t.status) : 'pending', createdAt: toDate(t.created_at) ?? new Date(0) })),
    notifications: simple(data.notifications, (n) => (uid(n.user_id) ? { ...legacy('notifications', n), user: uid(n.user_id), title: str(n.title), message: str(n.message), type: str(n.type), read: toBool(n.read), createdAt: toDate(n.created_at) ?? new Date(0) } : null)),
    disease: simple(data.disease_detections, (d) => ({ ...legacy('disease_detections', d), user: uid(d.user_id), cropType: str(d.crop_type), symptoms: str(d.symptoms), diagnosis: str(d.diagnosis), treatment: str(d.treatment), confidence: toNum(d.confidence), image: mapImage(d.image), createdAt: toDate(d.created_at) ?? new Date(0) })),
    content: simple(data.site_content, (c) => ({ key: strOrEmpty(c.key), value: str(c.value) ?? null, createdAt: toDate(c.updated_at), updatedAt: toDate(c.updated_at) })).map((c) =>
      c.key.startsWith('hero_image_') && !c.key.endsWith('_alt') ? { ...c, value: mapImage(c.value) ?? c.value } : c,
    ),
    blog: simple(data.blog_posts, (b) => ({ num: toNum(b.id), title: strOrEmpty(b.title) || `Post ${b.id}`, slug: strOrEmpty(b.slug) || `post-${b.id}`, body: strOrEmpty(b.body), image: mapImage(b.image), published: toBool(b.published, true), author: uid(b.author_id), createdAt: toDate(b.created_at) ?? new Date(0), updatedAt: toDate(b.updated_at) ?? toDate(b.created_at) ?? new Date(0) })),
    errors: simple(data.error_reports, (e) => ({ ...legacy('error_reports', e), reference: str(e.reference) || `ERR-LEGACY-${e.id}`, path: str(e.path), method: str(e.method), errorType: str(e.error_type), detail: str(e.detail), user: uid(e.user_id), userNote: str(e.user_note), status: String(e.status) === 'resolved' ? 'resolved' : 'open', resolvedAt: toDate(e.resolved_at), resolvedBy: uid(e.resolved_by), createdAt: toDate(e.created_at) ?? new Date(0) })),
    resets: simple(data.password_reset_requests, (r) => ({ ...legacy('password_reset_requests', r), user: uid(r.user_id), identifier: str(r.identifier), contactPhone: str(r.contact_phone), status: String(r.status) === 'handled' ? 'handled' : 'open', handledAt: toDate(r.handled_at), handledBy: uid(r.handled_by), createdAt: toDate(r.created_at) ?? new Date(0) })),
    movements: simple(data.stock_movements, (m) => {
      const product = productId.get(toNum(m.product_id))?.oid;
      if (!product) return null;
      return { ...legacy('stock_movements', m), product, change: toNum(m.change), reason: ['sale', 'void', 'adjustment', 'restock'].includes(String(m.reason)) ? String(m.reason) : 'adjustment', sale: m.sale_id != null ? saleOid.get(toNum(m.sale_id)) : undefined, user: uid(m.user_id), balanceAfter: m.balance_after == null ? undefined : toNum(m.balance_after), note: str(m.note), createdAt: toDate(m.created_at) ?? new Date(0) };
    }),
  };

  const plan = {
    users: userDocs.length, products: productDocs.length, orders: orderDocs.length, sales: saleDocs.length,
    stockMovements: sets.movements.length, reviews: reviewKey.size, notifications: sets.notifications.length,
    contactMessages: sets.contact.length, trainingSessions: sets.training.length, diseaseDetections: sets.disease.length,
    siteContent: sets.content.length, blogPosts: sets.blog.length, errorReports: sets.errors.length,
    passwordResetRequests: sets.resets.length, images: imagesMoved,
  };
  console.log('Will write:', plan);
  if (problems.length) console.log(`\n${problems.length} note(s):\n - ${problems.join('\n - ')}\n`);

  if (!APPLY) {
    console.log('Dry run complete. Nothing was written. Re-run with --apply to migrate.');
    await mongoose.disconnect();
    return;
  }

  // ------------------------------------------------------------------ write
  const upsertAll = async (model: mongoose.Model<any>, docs: Row[], key: (d: Row) => Row) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    for (let i = 0; i < docs.length; i += 500) {
      const chunk = docs.slice(i, i + 500);
      await model.bulkWrite(
        chunk.map((d) => ({ replaceOne: { filter: key(d), replacement: d, upsert: true } })),
        { ordered: false, timestamps: false } as never,
      );
    }
  };
  const byId = (d: Row) => ({ _id: d._id });
  await upsertAll(User, userDocs, byId);
  await upsertAll(Product, productDocs, byId);
  await upsertAll(Order, orderDocs, (d) => ({ num: d.num }));
  await upsertAll(Sale, saleDocs, byId);
  await upsertAll(StockMovement, sets.movements, byId);
  await upsertAll(Review, [...reviewKey.values()], (d) => ({ product: d.product, user: d.user }));
  await upsertAll(Notification, sets.notifications, byId);
  await upsertAll(ContactMessage, sets.contact, byId);
  await upsertAll(TrainingSession, sets.training, byId);
  await upsertAll(DiseaseDetection, sets.disease, byId);
  await upsertAll(SiteContent, sets.content, (d) => ({ key: d.key }));
  await upsertAll(BlogPost, sets.blog, (d) => ({ num: d.num }));
  await upsertAll(ErrorReport, sets.errors, byId);
  await upsertAll(PasswordResetRequest, sets.resets, byId);

  const max = (rows: Row[]) => rows.reduce((m, r) => Math.max(m, toNum(r.id)), 0);
  await bumpCounter('product', max(data.products));
  await bumpCounter('order', max(data.orders));
  await bumpCounter('sale', max(data.sales));
  await bumpCounter('blog', max(data.blog_posts));

  // --------------------------------------------------------------- validate
  const check = async (label: string, actual: Promise<number>, expected: number) => {
    const n = await actual;
    console.log(`${n >= expected ? 'OK ' : 'BAD'} ${label}: ${n} in MongoDB, ${expected} expected`);
    return n >= expected;
  };
  const results = await Promise.all([
    check('users', User.countDocuments({ legacyId: { $ne: null } }), userDocs.length),
    check('products', Product.countDocuments({ num: { $in: productDocs.map((p) => p.num) } }), productDocs.length),
    check('orders', Order.countDocuments({ num: { $in: orderDocs.map((o) => o.num) } }), orderDocs.length),
    check('sales', Sale.countDocuments({ num: { $in: saleDocs.map((s) => s.num) } }), saleDocs.length),
    check('reviews', Review.countDocuments(), reviewKey.size),
    check('blog posts', BlogPost.countDocuments({ num: { $in: sets.blog.map((b) => b.num) } }), sets.blog.length),
  ]);
  const orphanOrders = await Order.countDocuments({ user: { $nin: [...userId.values()] }, num: { $in: orderDocs.map((o) => o.num) } });
  console.log(`${orphanOrders === 0 ? 'OK ' : 'BAD'} orders pointing at a missing user: ${orphanOrders}`);
  const sample = userDocs.find((u) => u.passwordHash);
  if (sample) {
    const stored = await User.findById(sample._id, 'passwordHash').lean();
    console.log(`${stored?.passwordHash === sample.passwordHash ? 'OK ' : 'BAD'} password hashes carried over unchanged (users keep their passwords)`);
  }
  console.log(results.every(Boolean) && orphanOrders === 0 ? '\nMigration complete and verified.' : '\nMigration finished WITH PROBLEMS - see BAD lines above.');
  await mongoose.disconnect();
}

/** Deterministic ObjectId per (table, old id), so re-runs update in place. */
function legacyOid(table: string, id: number): string {
  const tableCode = TABLES.indexOf(table) + 1;
  return (tableCode.toString(16).padStart(4, '0') + id.toString(16).padStart(20, '0')).slice(0, 24);
}

main().catch(async (err) => {
  console.error('Migration failed:', err.message);
  await mongoose.disconnect().catch(() => undefined);
  process.exit(1);
});
