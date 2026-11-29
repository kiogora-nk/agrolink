import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BlogPost } from '../src/models/misc.js';
import { Product } from '../src/models/Product.js';
import { Sale, StockMovement } from '../src/models/Sale.js';
import { nextNum } from '../src/services/counters.js';
import { agent, loggedIn, makeProduct, startDb, stopDb } from './helpers.js';

beforeAll(startDb);
afterAll(stopDb);

describe('point of sale', () => {
  it('checks out cash at server prices, writes the stock ledger, is idempotent', async () => {
    const cashier = await loggedIn('cashier');
    const p1 = await makeProduct({ price: 120, stock: 10 });
    const p2 = await makeProduct({ price: 80.5, stock: 3 });
    const body = { idempotencyKey: 'pos-key-000001', paymentMethod: 'cash', cart: [{ id: p1.num, qty: 2 }, { id: p2.num, qty: 1 }, { id: p1.num, qty: 1 }] };
    const res = await cashier.a.post('/api/pos/checkout').send(body);
    expect(res.status).toBe(201);
    const sale = await Sale.findOne({ num: res.body.sale.id }).lean();
    expect(sale!.total).toBe(440.5);
    expect(sale!.paymentStatus).toBe('confirmed');
    expect((await Product.findById(p1._id).lean())!.stock).toBe(7);
    expect(await StockMovement.countDocuments({ sale: sale!._id })).toBe(2);
    const again = await cashier.a.post('/api/pos/checkout').send(body);
    expect(again.body.duplicate).toBe(true);
    expect(await Sale.countDocuments()).toBe(1);
  });

  it('rejects an over-stock cart without recording anything', async () => {
    const cashier = await loggedIn('cashier');
    const p1 = await makeProduct({ stock: 5 });
    const p2 = await makeProduct({ stock: 1 });
    const res = await cashier.a.post('/api/pos/checkout').send({ idempotencyKey: 'pos-key-000002', paymentMethod: 'cash', cart: [{ id: p1.num, qty: 2 }, { id: p2.num, qty: 2 }] });
    expect(res.status).toBe(400);
    expect((await Product.findById(p1._id).lean())!.stock).toBe(5); // rolled back
    expect(await Sale.countDocuments({ idempotencyKey: 'pos-key-000002' })).toBe(0);
  });

  it('keeps M-Pesa pending until an admin confirms; voids return stock', async () => {
    const cashier = await loggedIn('cashier');
    const admin = await loggedIn('admin');
    const p = await makeProduct({ price: 50, stock: 4 });
    const res = await cashier.a.post('/api/pos/checkout').send({ idempotencyKey: 'pos-key-000003', paymentMethod: 'mpesa', cart: [{ id: p.num, qty: 2 }] });
    const id = res.body.sale.id;
    expect((await cashier.a.post(`/api/pos/sales/${id}/payment`).send({ action: 'confirm', paymentReference: 'QK73HS92LM' })).status).toBe(403);
    expect((await admin.a.post(`/api/pos/sales/${id}/payment`).send({ action: 'confirm', paymentReference: 'bad' })).status).toBe(400);
    expect((await admin.a.post(`/api/pos/sales/${id}/payment`).send({ action: 'confirm', paymentReference: 'qk73hs92lm' })).status).toBe(200);
    expect((await Sale.findOne({ num: id }).lean())!.paymentReference).toBe('QK73HS92LM');
    expect((await admin.a.post(`/api/pos/sales/${id}/void`).send({ reason: 'x' })).status).toBe(400);
    expect((await admin.a.post(`/api/pos/sales/${id}/void`).send({ reason: 'Customer returned' })).status).toBe(200);
    expect((await Product.findById(p._id).lean())!.stock).toBe(4);
    expect((await admin.a.post(`/api/pos/sales/${id}/void`).send({ reason: 'Again please' })).status).toBe(400);
    const summary = await admin.a.get('/api/pos/summary');
    expect(summary.body.voided.count).toBeGreaterThan(0);
    expect((await cashier.a.get('/api/pos/summary')).status).toBe(403);
    const mine = await cashier.a.get('/api/pos/sales');
    expect(mine.body.scope).toBe('mine');
    expect((await cashier.a.get(`/api/pos/sales/${id}`)).status).toBe(200);
    const otherCashier = await loggedIn('cashier');
    expect((await otherCashier.a.get(`/api/pos/sales/${id}`)).status).toBe(403);
  });
});

describe('SEO and health', () => {
  it('serves health, readiness, robots and a sitemap of public content', async () => {
    expect((await agent().get('/api/health')).body.status).toBe('ok');
    expect((await agent().get('/api/ready')).status).toBe(200);
    const robots = await agent().get('/robots.txt');
    expect(robots.text).toMatch(/Disallow: \/admin/);
    expect(robots.text).toMatch(/Sitemap: https:\/\/biofarm\.test\/sitemap\.xml/);
    const p = await makeProduct({ name: 'Sitemap Fruit' });
    await makeProduct({ name: 'Secret', status: 'pending' });
    await BlogPost.create({ num: await nextNum('blog'), title: 'Hello', slug: 'hello-world', body: 'Body', published: true });
    const sm = await agent().get('/sitemap.xml');
    expect(sm.text).toContain(`https://biofarm.test/product/${p.num}`);
    expect(sm.text).toContain('https://biofarm.test/blog/hello-world');
  });

  it('renders product head tags with JSON-LD and no rating markup', async () => {
    const p = await makeProduct({ name: 'Red Dragon <Fruit>', price: 680, stock: 0, image: 'https://example.org/x.jpg' });
    const res = await agent().get(`/api/seo/head?path=/product/${p.num}`);
    expect(res.body.status).toBe(200);
    const head: string = res.body.head;
    expect(head).toContain('<title>Red Dragon &lt;Fruit&gt; - Fruits | BioFarm Fruits</title>');
    expect(head).toContain(`<link rel="canonical" href="https://biofarm.test/product/${p.num}">`);
    expect(head).toContain('OutOfStock');
    expect(head).not.toContain('aggregateRating');
    expect(head).not.toMatch(/<\/script>.*<\/script>.*Fruit>/s);
    const priv = await agent().get('/api/seo/head?path=/admin/orders');
    expect(priv.body.head).toContain('noindex, nofollow');
    const missing = await agent().get('/api/seo/head?path=/product/987654');
    expect(missing.body.status).toBe(404);
    const search = await agent().get('/api/seo/head?path=/products&search=search%3Dmango');
    expect(search.body.head).toContain('noindex');
  });

  it('answers unknown API routes with a JSON 404', async () => {
    const res = await agent().get('/api/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('not_found');
  });
});
