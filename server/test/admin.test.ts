import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BlogPost, ContactMessage, ErrorReport, JobRun, Notification, PasswordResetRequest, SiteContent } from '../src/models/misc.js';
import { Product } from '../src/models/Product.js';
import { User } from '../src/models/User.js';
import { sentLog } from '../src/services/email.js';
import { agent, loggedIn, makeProduct, makeUser, startDb, stopDb } from './helpers.js';

beforeAll(startDb);
afterAll(stopDb);

describe('access control', () => {
  it('blocks non-admins from admin, chief and POS APIs', async () => {
    const { a } = await loggedIn('customer');
    expect((await agent().get('/api/admin/dashboard')).status).toBe(401);
    expect((await a.get('/api/admin/dashboard')).status).toBe(403);
    expect((await a.get('/api/chief/dashboard')).status).toBe(403);
    expect((await a.get('/api/pos/catalogue')).status).toBe(403);
    const admin = await loggedIn('admin');
    expect((await admin.a.get('/api/admin/dashboard')).status).toBe(200);
    expect((await admin.a.get('/api/chief/dashboard')).status).toBe(403);
  });
});

describe('admin workflows', () => {
  it('approves a pending product (with starter reviews) and edits it', async () => {
    const { a } = await loggedIn('admin');
    const p = await makeProduct({ status: 'pending' });
    expect((await a.post(`/api/admin/products/${p.num}/approve`)).status).toBe(200);
    expect((await Product.findById(p._id).lean())!.status).toBe('approved');
    const edit = await a.put(`/api/admin/products/${p.num}`).field('name', 'Renamed').field('price', '321').field('category', 'fruits').field('featured', 'on').field('status', 'approved').field('imageUrl', 'example.org/pic.jpg');
    expect(edit.status).toBe(200);
    const after = await Product.findById(p._id).lean();
    expect(after).toMatchObject({ name: 'Renamed', price: 321, featured: true, image: 'https://example.org/pic.jpg' });
    expect((await a.post(`/api/admin/products/${p.num}/reject`)).status).toBe(200);
    expect((await a.delete(`/api/admin/products/${p.num}`)).status).toBe(200);
    expect(await Product.exists({ _id: p._id })).toBeNull();
  });

  it('updates order status and notifies the customer', async () => {
    const p = await makeProduct();
    const buyer = await loggedIn();
    const placed = await buyer.a.post('/api/orders').send({ productId: p.num, quantity: 1, deliveryAddress: 'X', deliveryPhone: '0712345678' });
    const { a } = await loggedIn('admin');
    expect((await a.post(`/api/admin/orders/${placed.body.order.id}/status`).send({ status: 'bogus' })).status).toBe(400);
    expect((await a.post(`/api/admin/orders/${placed.body.order.id}/status`).send({ status: 'delivered' })).status).toBe(200);
    expect(await Notification.exists({ user: buyer.user._id, title: 'Order update' })).toBeTruthy();
    const search = await a.get(`/api/admin/orders?q=${encodeURIComponent(buyer.user.username)}`);
    expect(search.body.orders.length).toBe(1);
    expect(search.body.counts.delivered).toBeGreaterThan(0);
  });

  it('replies to, reads and deletes contact messages', async () => {
    const { a } = await loggedIn('admin');
    const m = await ContactMessage.create({ name: 'Ann', email: 'ann@example.org', message: 'Hello' });
    sentLog.length = 0;
    expect((await a.post(`/api/admin/messages/${m._id}/reply`).send({ reply: '' })).status).toBe(400);
    const r = await a.post(`/api/admin/messages/${m._id}/reply`).send({ reply: 'Thanks Ann' });
    expect(r.status).toBe(200);
    expect(sentLog.some((s) => String(s.to).includes('ann@example.org'))).toBe(true);
    expect((await ContactMessage.findById(m._id).lean())!.replied).toBe(true);
    expect((await a.delete(`/api/admin/messages/${m._id}`)).status).toBe(200);
    expect((await a.get('/api/admin/messages/notanid')).status).toBe(404);
  });

  it('suspends users (not chief admins), messages and broadcasts', async () => {
    const { a } = await loggedIn('admin');
    const { user: victim, username, password } = await makeUser();
    const { user: chief } = await makeUser('chief_admin');
    expect((await a.post(`/api/admin/users/${chief._id}/suspend`)).status).toBe(403); // only a chief may touch a chief
    expect((await a.post(`/api/admin/users/${victim._id}/suspend`)).body.isActive).toBe(false);
    expect((await agent().post('/api/auth/login').send({ username, password })).status).toBe(403);
    const msg = await a.post(`/api/admin/users/${victim._id}/message`).send({ message: 'Hello', sendWhatsapp: true });
    expect(msg.body.whatsapp).toMatch(/^https:\/\/wa\.me\/254712345678\?text=Hello$/);
    const b = await a.post('/api/admin/notify').send({ title: 'News', message: 'Sale on' });
    expect(b.body.message).toMatch(/Notification sent to \d+ user/);
  });

  it('handles reset requests and the error console', async () => {
    const { a } = await loggedIn('admin');
    const { user } = await makeUser();
    const req = await PasswordResetRequest.create({ user: user._id, identifier: user.username, contactPhone: '0712345678' });
    const link = await a.post(`/api/admin/reset-requests/${req._id}/link`);
    expect(link.status).toBe(200);
    expect(link.body.link).toMatch(/^https:\/\/biofarm\.test\/reset-password\//);
    expect((await a.get('/api/admin/reset-requests?status=handled')).body.counts.handled).toBe(1);
    const report = await ErrorReport.create({ reference: 'ERR-TEST-1', path: '/x', method: 'GET', errorType: 'Boom', user: user._id });
    expect((await a.post(`/api/admin/errors/${report._id}/resolve`)).status).toBe(200);
    expect(await Notification.exists({ user: user._id, type: 'resolved' })).toBeTruthy();
    const note = await agent().post('/api/report-issue/ERR-TEST-1').send({ note: 'I was ordering' });
    expect(note.body.message).toMatch(/notified/);
  });

  it('saves CMS content and it appears in /api/config', async () => {
    const { a } = await loggedIn('admin');
    expect((await a.put('/api/admin/cms').field('hero_title', 'Fresh Title').field('about_body', '')).status).toBe(200);
    const cfg = await agent().get('/api/config');
    expect(cfg.body.content.hero_title).toBe('Fresh Title');
    expect(cfg.body.content.about_body).toBe('');
    expect(await SiteContent.countDocuments({ key: 'hero_title' })).toBe(1);
  });

  it('creates, edits, publishes and deletes blog posts with unique slugs', async () => {
    const { a } = await loggedIn('admin');
    const p1 = await a.post('/api/admin/blog').field('title', 'Growing Dragon Fruit').field('body', 'Long body text here').field('published', 'on');
    const p2 = await a.post('/api/admin/blog').field('title', 'Growing Dragon Fruit').field('body', 'Draft').field('published', '');
    expect(p1.body.post.slug).toBe('growing-dragon-fruit');
    expect(p2.body.post.slug).toBe('growing-dragon-fruit-2');
    const list = await agent().get('/api/blog');
    expect(list.body.posts.map((p: { slug: string }) => p.slug)).toEqual(['growing-dragon-fruit']);
    expect((await agent().get('/api/blog/growing-dragon-fruit-2')).status).toBe(404);
    expect((await a.put(`/api/admin/blog/${p2.body.post.id}`).field('title', 'Now Live').field('body', 'x').field('published', 'true')).status).toBe(200);
    expect((await agent().get('/api/blog/growing-dragon-fruit-2')).status).toBe(200);
    expect((await a.delete(`/api/admin/blog/${p1.body.post.id}`)).status).toBe(200);
    expect(await BlogPost.countDocuments()).toBe(1);
  });
});

describe('chief admin', () => {
  it('manages roles, verification and unique batch numbers', async () => {
    const { a, user: me } = await loggedIn('chief_admin');
    const { user: target } = await makeUser();
    expect((await a.post(`/api/chief/users/${me._id}/role`).send({ role: 'admin', confirmPassword: 'Password#123' })).status).toBe(403); // never your own access
    expect((await a.post(`/api/chief/users/${target._id}/batch-number`).send({ batchNumber: 'b-001' })).status).toBe(400);
    expect((await a.post(`/api/chief/users/${target._id}/role`).send({ role: 'chief_admin' })).status).toBe(403); // needs the password again
    expect((await a.post(`/api/chief/users/${target._id}/role`).send({ role: 'chief_admin', confirmPassword: 'Password#123' })).status).toBe(200);
    expect((await a.post(`/api/chief/users/${target._id}/batch-number`).send({ batchNumber: 'b-001' })).status).toBe(200);
    expect((await User.findById(target._id).lean())!.batchNumber).toBe('B-001');
    expect((await a.post(`/api/chief/users/${me._id}/batch-number`).send({ batchNumber: 'B-001' })).status).toBe(409);
    expect((await a.post(`/api/chief/users/${target._id}/verify`)).body.verified).toBe(true);
    const staff = await a.post('/api/chief/staff').send({ username: 'till one', email: 'till@example.org', password: 'temporary1', role: 'cashier' });
    expect(staff.status).toBe(201);
    expect((await User.findOne({ email: 'till@example.org' }).lean())!.role).toBe('cashier');
  });

  it('sends monthly reports at most once per month via cron', async () => {
    expect((await agent().post('/api/cron/monthly-reports').set('x-cron-secret', 'wrong')).status).toBe(403);
    const r1 = await agent().post('/api/cron/monthly-reports').set('x-cron-secret', 'cron-test-secret');
    expect(r1.status).toBe(200);
    const r2 = await agent().post('/api/cron/monthly-reports').set('x-cron-secret', 'cron-test-secret');
    expect(r2.body.message).toMatch(/already sent/);
    expect(await JobRun.countDocuments()).toBe(1);
    const { a } = await loggedIn('chief_admin');
    const pdf = await a.get('/api/chief/reports/preview.pdf');
    expect(pdf.headers['content-type']).toBe('application/pdf');
  });
});
