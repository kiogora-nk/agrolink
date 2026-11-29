import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DiseaseDetection, Notification, Review } from '../src/models/misc.js';
import { Order } from '../src/models/Order.js';
import { Product } from '../src/models/Product.js';
import { agent, loggedIn, makeProduct, startDb, stopDb } from './helpers.js';

beforeAll(startDb);
afterAll(stopDb);

describe('catalogue', () => {
  it('lists approved products only, filters, searches and paginates', async () => {
    await makeProduct({ name: 'Zebra Dragon Fruit', category: 'fruits' });
    await makeProduct({ name: 'Hidden', status: 'pending' });
    await makeProduct({ name: 'Avocado Seedling Z', category: 'seedlings' });
    const all = await agent().get('/api/products');
    expect(all.status).toBe(200);
    expect(all.body.products.some((p: { name: string }) => p.name === 'Hidden')).toBe(false);
    expect(all.body.categories).toEqual(expect.arrayContaining(['fruits', 'seedlings']));
    const seed = await agent().get('/api/products?category=seedlings');
    expect(seed.body.products.every((p: { category: string }) => p.category === 'seedlings')).toBe(true);
    const search = await agent().get('/api/products?search=zebra');
    expect(search.body.products.map((p: { name: string }) => p.name)).toEqual(['Zebra Dragon Fruit']);
    const regex = await agent().get('/api/products?search=' + encodeURIComponent('(.*'));
    expect(regex.status).toBe(200);
    const bad = await agent().get('/api/products?page=abc');
    expect(bad.body.page).toBe(1);
  });

  it('shows a product, counts the view, seeds starter reviews once', async () => {
    const p = await makeProduct({ name: 'Hass Seedlings', category: 'seedlings' });
    const r1 = await agent().get(`/api/products/${p.num}`);
    expect(r1.status).toBe(200);
    expect(r1.body.product.id).toBe(p.num);
    expect(r1.body.reviews.length).toBe(3);
    expect(r1.body.reviews.every((r: { starter: boolean }) => r.starter)).toBe(true);
    await agent().get(`/api/products/${p.num}`);
    expect(await Review.countDocuments({ product: p._id })).toBe(3);
    expect((await Product.findById(p._id).lean())!.views).toBe(2);
    expect((await agent().get('/api/products/999999')).status).toBe(404);
    expect((await agent().get('/api/products/abc')).status).toBe(404);
  });

  it('home returns featured, latest and hero tiles', async () => {
    await makeProduct({ name: 'Featured One', featured: true, image: 'https://example.org/a.jpg' });
    const res = await agent().get('/api/home');
    expect(res.status).toBe(200);
    expect(res.body.featured.some((p: { name: string }) => p.name === 'Featured One')).toBe(true);
    expect(res.body.heroTiles.length).toBeGreaterThan(0);
  });

  it('lets a signed-in user review once (second time updates)', async () => {
    const p = await makeProduct();
    const { a } = await loggedIn();
    expect((await agent().post(`/api/products/${p.num}/reviews`).send({ rating: 5 })).status).toBe(401);
    expect((await a.post(`/api/products/${p.num}/reviews`).send({ rating: 9 })).status).toBe(400);
    expect((await a.post(`/api/products/${p.num}/reviews`).send({ rating: 4, comment: 'Nice' })).status).toBe(201);
    const second = await a.post(`/api/products/${p.num}/reviews`).send({ rating: 5, comment: 'Even better' });
    expect(second.body.message).toBe('Review updated!');
  });
});

describe('orders', () => {
  it('requires sign-in, validates, prices server-side and decrements stock', async () => {
    const p = await makeProduct({ price: 250, stock: 5 });
    expect((await agent().post('/api/orders').send({ productId: p.num, quantity: 1 })).status).toBe(401);
    const { a, user } = await loggedIn();
    const missing = await a.post('/api/orders').send({ productId: p.num, quantity: 1, deliveryAddress: '', deliveryPhone: '0712' });
    expect(missing.body.error.message).toMatch(/delivery address/);
    const tooMany = await a.post('/api/orders').send({ productId: p.num, quantity: 6, deliveryAddress: 'Plot 1', deliveryPhone: '0712345678' });
    expect(tooMany.body.error.message).toBe('Only 5 units available.');
    const ok = await a.post('/api/orders').send({ productId: p.num, quantity: 2, deliveryAddress: 'Plot 1', deliveryPhone: '0712345678', idempotencyKey: 'tok-abcdefgh-1' });
    expect(ok.status).toBe(201);
    expect(ok.body.order.orderNumber).toMatch(/^ORD-\d{5}$/);
    const order = await Order.findOne({ num: ok.body.order.id }).lean();
    expect(order!.totalPrice).toBe(500);
    expect(order!.productName).toBe(p.name);
    expect(String(order!.user)).toBe(String(user._id));
    expect((await Product.findById(p._id).lean())!.stock).toBe(3);
  });

  it('cannot be duplicated by a double submit', async () => {
    const p = await makeProduct({ stock: 10 });
    const { a } = await loggedIn();
    const body = { productId: p.num, quantity: 1, deliveryAddress: 'Plot 1', deliveryPhone: '0712345678', idempotencyKey: 'dup-key-12345' };
    const [r1, r2] = await Promise.all([a.post('/api/orders').send(body), a.post('/api/orders').send(body)]);
    expect([r1.status, r2.status].sort()).toEqual([200, 201]);
    expect(await Order.countDocuments({ idempotencyKey: 'dup-key-12345' })).toBe(1);
    expect((await Product.findById(p._id).lean())!.stock).toBe(9);
  });

  it('never oversells the last unit under concurrency', async () => {
    const p = await makeProduct({ stock: 1 });
    const buyers = await Promise.all([loggedIn(), loggedIn(), loggedIn(), loggedIn()]);
    const results = await Promise.all(
      buyers.map(({ a }, i) =>
        a.post('/api/orders').send({ productId: p.num, quantity: 1, deliveryAddress: 'X', deliveryPhone: '0712345678', idempotencyKey: `race-${i}-abcdefg` }),
      ),
    );
    expect(results.filter((r) => r.status === 201).length).toBe(1);
    expect((await Product.findById(p._id).lean())!.stock).toBe(0);
    expect(await Order.countDocuments({ product: p._id })).toBe(1);
  });

  it('shows receipts only to the owner or an admin, with PDF and QR', async () => {
    const p = await makeProduct();
    const owner = await loggedIn();
    const other = await loggedIn();
    const admin = await loggedIn('admin');
    const placed = await owner.a.post('/api/orders').send({ productId: p.num, quantity: 1, deliveryAddress: 'X', deliveryPhone: '0712345678' });
    const id = placed.body.order.id;
    const mine = await owner.a.get(`/api/orders/${id}`);
    expect(mine.status).toBe(200);
    expect(mine.body.qr).toMatch(/^data:image\/png;base64,/);
    expect((await other.a.get(`/api/orders/${id}`)).status).toBe(403);
    expect((await admin.a.get(`/api/orders/${id}`)).status).toBe(200);
    const pdf = await owner.a.get(`/api/orders/${id}/receipt.pdf`).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect((pdf.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');
    expect((await owner.a.get('/api/orders/mine')).body.orders.length).toBe(1);
    // Admins were notified (in the background).
    await new Promise((r) => setTimeout(r, 300));
    expect(await Notification.countDocuments({ user: admin.user._id, type: 'order' })).toBeGreaterThan(0);
  });
});

describe('forms and tools', () => {
  it('books training and sends contact messages (guests allowed)', async () => {
    const t = await agent().post('/api/training').send({ name: 'Jane', email: 'jane@example.org', phone: '0712345678', sessionType: 'avocado', preferredDate: '2026-12-15' });
    expect(t.status).toBe(201);
    const bad = await agent().post('/api/contact').send({ name: 'Jane', email: 'not-an-email', message: 'Hi' });
    expect(bad.status).toBe(400);
    const c = await agent().post('/api/contact').send({ name: 'Jane', email: 'jane@example.org', message: 'Do you deliver to Nakuru?' });
    expect(c.status).toBe(201);
  });

  it('accepts empty optional fields exactly as browser forms send them', async () => {
    const { a } = await loggedIn();
    const p = await makeProduct({ stock: 5 });
    const contact = await a.post('/api/contact').send({ name: 'Jane', email: 'jane@example.org', phone: '', subject: '', message: 'Hello' });
    expect(contact.status).toBe(201);
    const training = await a.post('/api/training').send({ name: 'Jane', email: 'jane@example.org', phone: '0712345678', sessionType: 'avocado', preferredDate: '', message: '' });
    expect(training.status).toBe(201);
    const order = await a.post('/api/orders').send({ productId: p.num, quantity: 1, deliveryAddress: 'X', deliveryPhone: '0712345678', notes: '', idempotencyKey: 'empty-notes-123' });
    expect(order.status).toBe(201);
    const profile = await a.patch('/api/profile').field('phone', '').field('location', '').field('bio', '');
    expect(profile.status).toBe(200);
    const review = await a.post(`/api/products/${p.num}/reviews`).send({ rating: 4, comment: '' });
    expect(review.status).toBe(201);
  });

  it('diagnoses crop disease from symptoms and records the scan', async () => {
    const { a } = await loggedIn();
    const res = await a.post('/api/disease-detection').field('cropType', 'tomato').field('symptoms', 'dark concentric rings on lower leaves, yellowing around spots');
    expect(res.status).toBe(201);
    expect(res.body.diagnosis).toBeTruthy();
    expect(res.body.confidence).toBeGreaterThan(0);
    expect(await DiseaseDetection.countDocuments()).toBe(1);
    expect((await a.get('/api/disease-detection/recent')).body.scans.length).toBe(1);
    expect((await a.post('/api/disease-detection').field('cropType', 'tomato').field('symptoms', '')).status).toBe(400);
  });

  it('stores uploads in GridFS with a thumbnail and serves them cached', async () => {
    const { a } = await loggedIn('farmer');
    const png = await sharp({ create: { width: 2400, height: 1200, channels: 3, background: '#cc3366' } }).jpeg().toBuffer();
    const res = await a.post('/api/products').field('name', 'Photo Product').field('price', '99').field('category', 'fruits').attach('image', png, 'photo.jpg');
    expect(res.status).toBe(201);
    const prod = await Product.findOne({ num: res.body.product.id }).lean();
    expect(prod!.status).toBe('pending');
    expect(prod!.image).toMatch(/^\/uploads\/[0-9a-f]{32}\.jpg$/);
    const full = await agent().get(prod!.image!);
    expect(full.status).toBe(200);
    expect(full.headers['cache-control']).toMatch(/immutable/);
    const meta = await sharp(full.body as Buffer).metadata();
    expect(Math.max(meta.width!, meta.height!)).toBe(1600);
    const thumb = await agent().get(`${prod!.image}?size=thumb`);
    expect((await sharp(thumb.body as Buffer).metadata()).width).toBe(480);
    const notImage = await a.post('/api/products').field('name', 'X').field('price', '1').attach('image', Buffer.from('hello'), 'x.jpg');
    expect(notImage.status).toBe(400);
    const exe = await a.post('/api/products').field('name', 'X').field('price', '1').attach('image', Buffer.from('MZ'), 'x.exe');
    expect(exe.body.error.message).toMatch(/not supported/);
  });

  it('customers cannot submit products', async () => {
    const { a } = await loggedIn('customer');
    expect((await a.post('/api/products').field('name', 'X').field('price', '1')).status).toBe(403);
  });
});

describe('notifications', () => {
  it('are scoped to their owner', async () => {
    const me = await loggedIn();
    const other = await loggedIn();
    const n = await Notification.create({ user: other.user._id, title: 'Hi', message: 'Secret' });
    expect((await me.a.post(`/api/notifications/${n._id}/read`)).status).toBe(404);
    expect((await me.a.delete(`/api/notifications/${n._id}`)).status).toBe(404);
    expect((await other.a.get('/api/notifications/summary')).body.unread).toBe(1);
    expect((await other.a.post(`/api/notifications/${n._id}/read`)).status).toBe(200);
    expect((await other.a.get('/api/notifications/summary')).body.unread).toBe(0);
    expect((await other.a.delete(`/api/notifications/${n._id}`)).status).toBe(200);
  });
});
