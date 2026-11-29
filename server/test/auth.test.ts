import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { User } from '../src/models/User.js';
import { sentLog } from '../src/services/email.js';
import { hashPassword, needsRehash, verifyPassword } from '../src/services/password.js';
import { agent, app, makeUser, startDb, stopDb } from './helpers.js';
import request from 'supertest';

beforeAll(startDb);
afterAll(stopDb);

// Vectors computed independently with Python hashlib, in Werkzeug's format.
const SCRYPT =
  'scrypt:32768:8:1$AbCdEfGhIjKlMnOp$09d7b086590e5b11d87003ab14a77050c5fb20e0c59986501597c0f44b3ed6f61f36cb65588ca6ede19f0115c073b4f4043d8a82b21ca5295832ca70255a39bf';
const PBKDF2 = 'pbkdf2:sha256:600000$q1w2e3r4t5y6u7i8$a4d2a31f2a8f12169b60fd102cf703c67571933a3e4d32d1d844ee1d0987e493';

describe('Werkzeug password compatibility', () => {
  it('verifies scrypt and pbkdf2 hashes from the Flask app', async () => {
    expect(await verifyPassword('Secret#2025', SCRYPT)).toBe(true);
    expect(await verifyPassword('Secret#2025', PBKDF2)).toBe(true);
    expect(await verifyPassword('wrong', SCRYPT)).toBe(false);
    expect(await verifyPassword('wrong', PBKDF2)).toBe(false);
    expect(await verifyPassword('x', 'garbage')).toBe(false);
  });

  it('round-trips new hashes', async () => {
    const h = await hashPassword('abc12345');
    expect(await verifyPassword('abc12345', h)).toBe(true);
    expect(needsRehash(h)).toBe(false);
    expect(needsRehash(PBKDF2)).toBe(true);
  });

  it('logs in a migrated pbkdf2 account and upgrades its hash', async () => {
    await User.create({ username: 'Legacy User', email: 'legacy@example.org', passwordHash: PBKDF2, role: 'customer' });
    const a = agent();
    const res = await a.post('/api/auth/login').send({ username: 'legacy user', password: 'Secret#2025' });
    expect(res.status).toBe(200);
    const after = await User.findOne({ username: 'Legacy User' }).lean();
    expect(after!.passwordHash!.startsWith('scrypt:32768:8:1$')).toBe(true);
    expect(await verifyPassword('Secret#2025', after!.passwordHash)).toBe(true);
  });
});

describe('register / login / logout', () => {
  it('rejects state-changing requests without the CSRF header', async () => {
    const res = await request(app).post('/api/auth/login').send({ username: 'x', password: 'y' });
    expect(res.status).toBe(403);
  });

  it('rejects a foreign Origin', async () => {
    const res = await request(app).post('/api/auth/login').set('X-Requested-With', 'fetch').set('Origin', 'https://evil.example').send({ username: 'x', password: 'y' });
    expect(res.status).toBe(403);
  });

  it('registers, never grants staff roles, and starts a session', async () => {
    const a = agent();
    const res = await a.post('/api/auth/register').send({
      username: 'new farmer', email: 'NewFarmer@Example.org', phone: '0712 345 678', password: 'longenough', confirmPassword: 'longenough', role: 'chief_admin',
    });
    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe('customer');
    expect(res.body.user.email).toBe('newfarmer@example.org');
    const me = await a.get('/api/auth/me');
    expect(me.body.user.username).toBe('new farmer');
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
  });

  it('validates registration fields with friendly messages', async () => {
    const a = agent();
    const short = await a.post('/api/auth/register').send({ username: 'abc', email: 'a@b.co', phone: '123', password: 'longenough', confirmPassword: 'longenough' });
    expect(short.status).toBe(400);
    expect(short.body.error.message).toMatch(/phone number looks too short/);
    const mismatch = await a.post('/api/auth/register').send({ username: 'abcd', email: 'a@b.co', phone: '0712345678', password: 'longenough', confirmPassword: 'different1' });
    expect(mismatch.body.error.message).toBe('Passwords do not match.');
  });

  it('rejects duplicate username and email', async () => {
    const { username, user } = await makeUser();
    const a = agent();
    const dupName = await a.post('/api/auth/register').send({ username: username.toUpperCase(), email: 'z@z.org', phone: '0712345678', password: 'longenough', confirmPassword: 'longenough' });
    expect(dupName.status).toBe(409);
    const dupEmail = await a.post('/api/auth/register').send({ username: 'unique name', email: user.email, phone: '0712345678', password: 'longenough', confirmPassword: 'longenough' });
    expect(dupEmail.body.error.message).toBe('Email already exists.');
  });

  it('logs in by email, refuses bad passwords and suspended accounts', async () => {
    const { user, password } = await makeUser();
    const a = agent();
    expect((await a.post('/api/auth/login').send({ username: user.email, password: 'nope' })).status).toBe(401);
    expect((await a.post('/api/auth/login').send({ username: user.email, password })).status).toBe(200);
    await User.updateOne({ _id: user._id }, { isActive: false });
    const blocked = await agent().post('/api/auth/login').send({ username: user.email, password });
    expect(blocked.status).toBe(403);
    // The existing session dies too.
    expect((await a.get('/api/auth/me')).body.user).toBeNull();
  });

  it('logs out', async () => {
    const { username, password } = await makeUser();
    const a = agent();
    await a.post('/api/auth/login').send({ username, password });
    await a.post('/api/auth/logout');
    expect((await a.get('/api/auth/me')).body.user).toBeNull();
  });
});

describe('password reset and change', () => {
  it('emails a one-time reset link that stops working after use', async () => {
    const { user } = await makeUser();
    const a = agent();
    sentLog.length = 0;
    const res = await a.post('/api/auth/forgot-password').send({ method: 'email', identifier: user.email });
    expect(res.status).toBe(200);
    const mail = sentLog.find((m) => String(m.to).includes(user.email));
    expect(mail).toBeTruthy();
    const token = mail!.text.match(/reset-password\/([\w.-]+)/)![1];
    expect((await a.get(`/api/auth/reset-password/${token}`)).body.valid).toBe(true);
    const reset = await a.post('/api/auth/reset-password').send({ token, password: 'brandnew99', confirmPassword: 'brandnew99' });
    expect(reset.status).toBe(200);
    expect((await a.post('/api/auth/login').send({ username: user.email, password: 'brandnew99' })).status).toBe(200);
    const again = await a.post('/api/auth/reset-password').send({ token, password: 'another999', confirmPassword: 'another999' });
    expect(again.status).toBe(400);
  });

  it('answers the same for unknown accounts and offers admin help', async () => {
    const res = await agent().post('/api/auth/forgot-password').send({ method: 'phone', identifier: '0799999999' });
    expect(res.status).toBe(200);
    expect(res.body.showAdminOption).toBe(true);
  });

  it('queues an admin-assisted reset', async () => {
    const res = await agent().post('/api/auth/admin-reset-request').send({ identifier: 'someone', contactPhone: '0700000000' });
    expect(res.status).toBe(201);
  });

  it('changes password with the current one and signs out other sessions', async () => {
    const { username, password } = await makeUser();
    const a = agent();
    const b = agent();
    await a.post('/api/auth/login').send({ username, password });
    await b.post('/api/auth/login').send({ username, password });
    expect((await a.post('/api/auth/change-password').send({ currentPassword: 'bad', newPassword: 'newpass123', confirmPassword: 'newpass123' })).status).toBe(400);
    const ok = await a.post('/api/auth/change-password').send({ currentPassword: password, newPassword: 'newpass123', confirmPassword: 'newpass123' });
    expect(ok.status).toBe(200);
    expect((await a.get('/api/auth/me')).body.user.username).toBe(username);
    expect((await b.get('/api/auth/me')).body.user).toBeNull();
  });
});
