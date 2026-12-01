import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditLog } from '../src/models/Rbac.js';
import { User } from '../src/models/User.js';
import { invalidatePermissions } from '../src/services/rbac.js';
import { agent, loggedIn, makeProduct, makeUser, startDb, stopDb } from './helpers.js';

beforeAll(startDb);
afterAll(stopDb);

const PW = 'Password#123'; // helpers.makeUser default
let n = 0;
const newUser = (role: string) => ({ username: `rbac_user_${++n}`, email: `rbac${n}@example.com`, role });

describe('RBAC: chief admin', () => {
  it('reaches every module and creates admins only after re-entering the password', async () => {
    const chief = await loggedIn('chief_admin');
    for (const path of ['/api/admin/dashboard', '/api/admin/users', '/api/admin/audit', '/api/chief/roles', '/api/chief/subscriptions', '/api/chief/dashboard', '/api/admin/cms', '/api/pos/catalogue']) {
      expect((await chief.a.get(path)).status, path).toBe(200);
    }
    const me = await chief.a.get('/api/auth/me');
    expect(me.body.user.permissions).toContain('admins.create');
    expect(me.body.user.can.chief).toBe(true);

    const noPw = await chief.a.post('/api/admin/users').send(newUser('admin'));
    expect(noPw.status).toBe(403);
    expect(noPw.body.error.code).toBe('reauth_required');
    const wrong = await chief.a.post('/api/admin/users').send({ ...newUser('admin'), confirmPassword: 'nope-nope' });
    expect(wrong.status).toBe(403);
    const ok = await chief.a.post('/api/admin/users').send({ ...newUser('admin'), confirmPassword: PW });
    expect(ok.status).toBe(201);
    expect(ok.body.user.role).toBe('admin');
    // Nobody knows the starting password: the new admin sets it via the link.
    expect(typeof ok.body.link === 'string' || ok.body.emailed === true).toBe(true);
    const log = await AuditLog.findOne({ action: 'user.create', targetId: ok.body.user.id }).lean();
    expect(log?.actorRole).toBe('chief_admin');
    expect(log?.ip).toBeTruthy();
  });

  it('protects the last chief admin from demotion and suspension', async () => {
    await User.updateMany({ role: 'chief_admin' }, { $set: { role: 'admin' } }); // start from exactly one chief
    const chief = await loggedIn('chief_admin');
    const self = await chief.a.post(`/api/admin/users/${chief.user._id}/role`).send({ role: 'admin', confirmPassword: PW });
    expect(self.status).toBe(403); // never your own access
    const second = await loggedIn('chief_admin');
    // Two chiefs: one may demote the other...
    expect((await second.a.post(`/api/admin/users/${chief.user._id}/role`).send({ role: 'admin', confirmPassword: PW })).status).toBe(200);
    // ...but not the last one standing.
    const other = await makeUser('chief_admin');
    await User.updateOne({ _id: other.user._id }, { $set: { isActive: false } });
    const last = await second.a.post(`/api/admin/users/${second.user._id}/status`).send({ active: false });
    expect(last.status).toBe(403); // self
    const third = await loggedIn('chief_admin');
    await User.updateOne({ _id: third.user._id }, { $set: { role: 'chief_admin' } });
    // Now demote third; second remains the only active chief.
    expect((await second.a.post(`/api/admin/users/${third.user._id}/role`).send({ role: 'admin', confirmPassword: PW })).status).toBe(200);
    const target = await User.findById(second.user._id).lean();
    expect(target?.role).toBe('chief_admin');
    const admin = await loggedIn('admin');
    expect((await admin.a.post(`/api/admin/users/${second.user._id}/status`).send({ active: false })).status).toBe(403);
  });
});

describe('RBAC: admins', () => {
  it('add users but cannot create, promote to or touch a chief admin, nor raise themselves', async () => {
    const admin = await loggedIn('admin');
    const chief = await makeUser('chief_admin');
    for (const role of ['customer', 'farmer', 'staff', 'cashier']) {
      const r = await admin.a.post('/api/admin/users').send(newUser(role));
      expect(r.status, role).toBe(201);
    }
    expect((await admin.a.post('/api/admin/users').send({ ...newUser('chief_admin'), confirmPassword: PW })).status).toBe(403);
    expect((await admin.a.post('/api/admin/users').send({ ...newUser('admin'), confirmPassword: PW })).status).toBe(403); // admins.create not granted by default
    expect((await admin.a.post('/api/chief/staff').send({ ...newUser('chief_admin'), confirmPassword: PW })).status).toBe(403); // old path too

    const buyer = await makeUser('customer');
    expect((await admin.a.post(`/api/admin/users/${buyer.user._id}/role`).send({ role: 'chief_admin', confirmPassword: PW })).status).toBe(403);
    expect((await admin.a.post(`/api/admin/users/${buyer.user._id}/role`).send({ role: 'admin', confirmPassword: PW })).status).toBe(403);
    expect((await admin.a.post(`/api/admin/users/${buyer.user._id}/role`).send({ role: 'farmer' })).status).toBe(200);
    expect((await admin.a.post(`/api/admin/users/${admin.user._id}/role`).send({ role: 'chief_admin', confirmPassword: PW })).status).toBe(403);
    expect((await admin.a.put('/api/chief/roles').send({ roles: { admin: ['admins.create'] }, confirmPassword: PW })).status).toBe(403);

    for (const [method, path, body] of [
      ['patch', `/api/admin/users/${chief.user._id}`, { email: 'taken-over@example.com' }],
      ['post', `/api/admin/users/${chief.user._id}/role`, { role: 'customer', confirmPassword: PW }],
      ['post', `/api/admin/users/${chief.user._id}/status`, { active: false }],
      ['post', `/api/admin/users/${chief.user._id}/reset-password`, {}],
      ['delete', `/api/admin/users/${chief.user._id}`, { confirmPassword: PW }],
    ] as const) {
      const r = await (admin.a as unknown as Record<string, (p: string) => { send: (b: unknown) => Promise<{ status: number }> }>)[method](path).send(body);
      expect(r.status, `${method} ${path}`).toBe(403);
    }
    expect((await User.findById(chief.user._id).lean())?.email).not.toBe('taken-over@example.com');
    const denied = await AuditLog.countDocuments({ action: 'access.denied', actor: admin.user._id });
    expect(denied).toBeGreaterThan(0);
  });

  it('edit, suspend (signs out) and reactivate ordinary users; delete only without records', async () => {
    const admin = await loggedIn('admin');
    const target = await loggedIn('customer');
    const edit = await admin.a.patch(`/api/admin/users/${target.user._id}`).send({ phone: '0712000111', location: 'Nakuru' });
    expect(edit.status).toBe(200);
    expect(edit.body.user.location).toBe('Nakuru');
    expect((await admin.a.post(`/api/admin/users/${target.user._id}/status`).send({ active: false, reason: 'test' })).status).toBe(200);
    expect((await target.a.get('/api/dashboard')).status).toBe(401); // signed out at once
    expect((await admin.a.post(`/api/admin/users/${target.user._id}/status`).send({ active: true })).status).toBe(200);
    const list = await admin.a.get('/api/admin/users?status=active&role=customer&q=' + encodeURIComponent((await User.findById(target.user._id).lean())!.username));
    expect(list.body.total).toBe(1);
    expect(list.body.stats.total).toBeGreaterThan(0);
    // Delete needs users.delete (not given to admins by default).
    expect((await admin.a.delete(`/api/admin/users/${target.user._id}`).send({ confirmPassword: PW })).status).toBe(403);
    const chief = await loggedIn('chief_admin');
    const p = await makeProduct({ stock: 3 });
    const relogin = agent();
    await relogin.post('/api/auth/login').send({ username: (await User.findById(target.user._id).lean())!.username, password: PW });
    await relogin.post('/api/orders').send({ productId: p.num, quantity: 1, deliveryAddress: 'x', deliveryPhone: '0712345678', idempotencyKey: 'rbac-order-0001' });
    expect((await chief.a.delete(`/api/admin/users/${target.user._id}`).send({ confirmPassword: PW })).status).toBe(409); // has an order
    const fresh = await makeUser('customer');
    expect((await chief.a.delete(`/api/admin/users/${fresh.user._id}`).send({ confirmPassword: PW })).status).toBe(200);
  });
});

describe('RBAC: staff, cashiers, farmers, buyers', () => {
  it('staff get only operational modules; farmers and buyers get no admin area at all', async () => {
    const staff = await loggedIn('staff');
    expect((await staff.a.get('/api/admin/products')).status).toBe(200);
    expect((await staff.a.get('/api/admin/orders')).status).toBe(200);
    for (const path of ['/api/admin/users', '/api/admin/cms', '/api/admin/audit', '/api/chief/roles', '/api/chief/subscriptions', '/api/pos/summary']) {
      expect((await staff.a.get(path)).status, path).toBe(403);
    }
    const cashier = await loggedIn('cashier');
    expect((await cashier.a.get('/api/pos/catalogue')).status).toBe(200);
    expect((await cashier.a.get('/api/admin/dashboard')).status).toBe(403);
    for (const role of ['farmer', 'customer']) {
      const u = await loggedIn(role);
      for (const path of ['/api/admin/dashboard', '/api/admin/users', '/api/chief/dashboard', '/api/pos/catalogue']) {
        expect((await u.a.get(path)).status, `${role} ${path}`).toBe(403);
      }
    }
    expect((await agent().get('/api/admin/users')).status).toBe(401);
  });

  it('a revoked permission stops working on the next request, and can be given back', async () => {
    const chief = await loggedIn('chief_admin');
    const staff = await loggedIn('staff');
    const roles = (await chief.a.get('/api/chief/roles')).body.roles as Array<{ key: string; permissions: string[] }>;
    const staffPerms = roles.find((r) => r.key === 'staff')!.permissions;
    expect((await chief.a.put('/api/chief/roles').send({ roles: { staff: staffPerms.filter((p) => p !== 'products.manage') } })).status).toBe(403); // no password
    expect((await chief.a.put('/api/chief/roles').send({ roles: { staff: staffPerms.filter((p) => p !== 'products.manage') }, confirmPassword: PW })).status).toBe(200);
    expect((await staff.a.get('/api/admin/products')).status).toBe(403);
    expect((await staff.a.get('/api/auth/me')).body.user.permissions).not.toContain('products.manage');
    await chief.a.put('/api/chief/roles').send({ roles: { staff: staffPerms }, confirmPassword: PW });
    expect((await staff.a.get('/api/admin/products')).status).toBe(200);
    const change = await AuditLog.findOne({ action: 'roles.permissions_change' }).sort({ createdAt: -1 }).lean();
    expect(change?.after).toBeTruthy();
    invalidatePermissions();
  });

  it('existing accounts keep working: log in, order, sell at the till', async () => {
    const buyer = await makeUser('customer');
    const login = await agent().post('/api/auth/login').send({ username: buyer.username, password: buyer.password });
    expect(login.status).toBe(200);
    expect(login.body.user.permissions).toEqual([]);
    const cashier = await loggedIn('cashier');
    const p = await makeProduct({ stock: 5, price: 10 });
    expect((await cashier.a.post('/api/pos/checkout').send({ idempotencyKey: 'rbac-till-00001', paymentMethod: 'cash', cart: [{ id: p.num, qty: 1 }] })).status).toBe(201);
    const farmer = await loggedIn('farmer');
    expect((await farmer.a.post('/api/products').field('name', 'Farmer RBAC Fruit').field('price', '5').field('category', 'fruits')).status).toBe(201);
  });
});

describe('audit log', () => {
  it('records logins (success and failure) and cannot be edited or deleted', async () => {
    const u = await makeUser('customer');
    await agent().post('/api/auth/login').send({ username: u.username, password: 'wrong-password' });
    await agent().post('/api/auth/login').send({ username: u.username, password: u.password });
    expect(await AuditLog.countDocuments({ action: 'auth.login_failed', targetId: String(u.user._id) })).toBe(1);
    expect(await AuditLog.countDocuments({ action: 'auth.login', actor: u.user._id })).toBe(1);
    await expect(AuditLog.updateOne({}, { $set: { action: 'x' } })).rejects.toThrow(/cannot be changed/);
    await expect(AuditLog.deleteMany({})).rejects.toThrow(/cannot be changed/);
    const admin = await loggedIn('admin');
    expect((await admin.a.get('/api/admin/audit')).status).toBe(403); // audit_logs.read is chief-only by default
    const chief = await loggedIn('chief_admin');
    const logins = await chief.a.get('/api/admin/audit?category=auth');
    expect(logins.body.entries.some((e: { action: string }) => e.action === 'auth.login_failed')).toBe(true);
  });

  it('records admin actions automatically, including failures', async () => {
    const admin = await loggedIn('admin');
    const p = await makeProduct({ status: 'pending' });
    expect((await admin.a.post(`/api/admin/products/${p.num}/approve`)).status).toBe(200);
    await admin.a.post('/api/admin/products/999999/approve');
    await new Promise((r) => setTimeout(r, 100)); // written after the response
    expect(await AuditLog.countDocuments({ actor: admin.user._id, action: /products\/:id\/approve/, status: 'success' })).toBe(1);
    expect(await AuditLog.countDocuments({ actor: admin.user._id, action: /products\/:id\/approve/, status: 'failure' })).toBe(1);
  });
});
