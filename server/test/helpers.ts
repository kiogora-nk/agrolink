import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { connectDb } from '../src/config/db.js';
import { Product } from '../src/models/Product.js';
import { User } from '../src/models/User.js';
import { nextNum } from '../src/services/counters.js';
import { hashPassword } from '../src/services/password.js';

export const app = createApp();

export async function startDb() {
  await connectDb();
  await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
}

export async function stopDb() {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}

/** A supertest agent that keeps cookies and sends the CSRF header. */
export function agent() {
  const a = request.agent(app);
  const wrap = (method: 'post' | 'put' | 'patch' | 'delete') => (url: string) => a[method](url).set('X-Requested-With', 'fetch');
  return {
    raw: a,
    get: (url: string) => a.get(url),
    post: wrap('post'),
    put: wrap('put'),
    patch: wrap('patch'),
    delete: wrap('delete'),
  };
}

let counter = 0;
export async function makeUser(role = 'customer', password = 'Password#123', extra: Record<string, unknown> = {}) {
  counter++;
  const username = `${role}_${counter}_${Math.random().toString(36).slice(2, 6)}`;
  const user = await User.create({
    username,
    email: `${username}@example.org`,
    phone: '0712345678',
    role,
    passwordHash: await hashPassword(password),
    ...extra,
  });
  return { user, username, password };
}

export async function loggedIn(role = 'customer') {
  const { user, username, password } = await makeUser(role);
  const a = agent();
  const res = await a.post('/api/auth/login').send({ username, password });
  if (res.status !== 200) throw new Error(`login failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { a, user };
}

export async function makeProduct(extra: Record<string, unknown> = {}) {
  return Product.create({
    num: await nextNum('product'),
    name: `Product ${Math.random().toString(36).slice(2, 7)}`,
    description: 'Fresh produce',
    price: 100,
    category: 'fruits',
    stock: 10,
    status: 'approved',
    ...extra,
  });
}
