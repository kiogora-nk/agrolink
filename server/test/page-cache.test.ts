import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Product } from '../src/models/Product.js';
import { agent, loggedIn, makeProduct, startDb, stopDb } from './helpers.js';

beforeAll(startDb);
afterAll(stopDb);

describe('cached product pages never go stale after a change', () => {
  it('shows an admin price change and a new review straight away; counts views', async () => {
    const admin = await loggedIn('admin');
    const shopper = await loggedIn('customer');
    const p = await makeProduct({ price: 100, stock: 5, name: 'Cache Test Fruit' });
    const first = await agent().get(`/api/products/${p.num}`);
    expect(first.status).toBe(200);
    expect(first.body.product.price).toBe(100);

    const upd = await admin.a.put(`/api/admin/products/${p.num}`).field('name', 'Cache Test Fruit').field('price', '250').field('category', 'fruits').field('stock', '5');
    expect(upd.status).toBe(200);
    expect((await agent().get(`/api/products/${p.num}`)).body.product.price).toBe(250);

    const before = (await agent().get(`/api/products/${p.num}`)).body.reviewCount;
    expect((await shopper.a.post(`/api/products/${p.num}/reviews`).send({ rating: 5, comment: 'Lovely and fresh' })).status).toBe(201);
    const after = await shopper.a.get(`/api/products/${p.num}`);
    expect(after.body.reviewCount).toBe(before + 1);
    expect(after.body.myReview).toEqual({ rating: 5, comment: 'Lovely and fresh' });
    // Another visitor never sees someone else's review form state.
    expect((await agent().get(`/api/products/${p.num}`)).body.myReview).toBeNull();

    await new Promise((r) => setTimeout(r, 200)); // view counter is written in the background
    expect((await Product.findOne({ num: p.num }).lean())!.views).toBeGreaterThanOrEqual(5);
  });
});
