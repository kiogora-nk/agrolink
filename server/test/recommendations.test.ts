import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Order } from '../src/models/Order.js';
import { Sale } from '../src/models/Sale.js';
import { nextNum } from '../src/services/counters.js';
import { clearRecommendationCache } from '../src/services/recommendations.js';
import { agent, loggedIn, makeProduct, makeUser, startDb, stopDb } from './helpers.js';

beforeAll(startDb);
afterAll(stopDb);

async function order(user: unknown, product: { _id: unknown; num: number; name: string }) {
  const num = await nextNum('order');
  await Order.create({ num, user, product: product._id, productName: product.name, productNum: product.num, quantity: 1, totalPrice: 100 });
}

describe('recommendations', () => {
  it('ranks products bought together first and never suggests out-of-stock items', async () => {
    const seedlings = await makeProduct({ name: 'Dragon Fruit Seedlings', category: 'seedlings' });
    const posts = await makeProduct({ name: 'Concrete Trellis Posts', category: 'grains' }); // different category on purpose
    const fertiliser = await makeProduct({ name: 'Organic Manure', category: 'vegetables' });
    const soldOut = await makeProduct({ name: 'Sold Out Item', category: 'grains', stock: 0 });
    const unrelated = await makeProduct({ name: 'Mango', category: 'fruits' });
    const cashier = (await makeUser('cashier')).user;
    // Three till baskets with seedlings + posts, one with seedlings + manure + the sold-out item.
    for (let i = 0; i < 3; i++) {
      await Sale.create({
        num: await nextNum('sale'), cashier: cashier._id, subtotal: 1, total: 1, paymentStatus: 'confirmed',
        items: [
          { product: seedlings._id, productName: seedlings.name, unitPrice: 1, quantity: 1, lineTotal: 1 },
          { product: posts._id, productName: posts.name, unitPrice: 1, quantity: 1, lineTotal: 1 },
        ],
      });
    }
    await Sale.create({
      num: await nextNum('sale'), cashier: cashier._id, subtotal: 1, total: 1, paymentStatus: 'confirmed',
      items: [
        { product: seedlings._id, productName: seedlings.name, unitPrice: 1, quantity: 1, lineTotal: 1 },
        { product: fertiliser._id, productName: fertiliser.name, unitPrice: 1, quantity: 1, lineTotal: 1 },
        { product: soldOut._id, productName: soldOut.name, unitPrice: 1, quantity: 1, lineTotal: 1 },
      ],
    });
    clearRecommendationCache();
    const res = await agent().get(`/api/products/${seedlings.num}`);
    expect(res.body.relatedBasis).toBe('purchases');
    const names = res.body.related.map((r: { name: string }) => r.name);
    expect(names[0]).toBe('Concrete Trellis Posts');
    expect(names[1]).toBe('Organic Manure');
    expect(names).not.toContain('Sold Out Item');
    expect(names).not.toContain('Dragon Fruit Seedlings');
    expect(names).toEqual(['Concrete Trellis Posts', 'Organic Manure', 'Mango']); // gap filled with the other in-stock product
    void unrelated;
  });

  it('online customers who bought X also bought Y', async () => {
    const avocado = await makeProduct({ name: 'Hass Seedling', category: 'seedlings' });
    const kit = await makeProduct({ name: 'Grafting Kit', category: 'dairy' });
    for (let i = 0; i < 2; i++) {
      const { user } = await makeUser();
      await order(user._id, avocado);
      await order(user._id, kit);
    }
    clearRecommendationCache();
    const res = await agent().get(`/api/products/${avocado.num}`);
    expect(res.body.related[0].name).toBe('Grafting Kit');
  });

  it('personalises from recently viewed products and order history', async () => {
    const tomato = await makeProduct({ name: 'Tomato Seeds', category: 'vegetables', subCategory: 'tomato' });
    const stakes = await makeProduct({ name: 'Tomato Stakes', category: 'livestock' });
    const tomato2 = await makeProduct({ name: 'Cherry Tomato Seeds', category: 'vegetables', subCategory: 'tomato' });
    const { user } = await makeUser();
    await order(user._id, tomato);
    await order(user._id, stakes);
    clearRecommendationCache();
    // A guest who just viewed the tomato seeds: co-purchase first, then same sub-category.
    const guest = await agent().get(`/api/recommendations?seen=${tomato.num}&exclude=${tomato.num}&limit=3`);
    expect(guest.status).toBe(200);
    expect(guest.body.personalised).toBe(true);
    const names = guest.body.products.map((p: { name: string }) => p.name);
    expect(names[0]).toBe('Tomato Stakes');
    expect(names).toContain('Cherry Tomato Seeds');
    expect(names).not.toContain('Tomato Seeds');
    void tomato2;
    // A brand-new visitor still gets sensible (popular / featured) suggestions.
    const fresh = await agent().get('/api/recommendations?limit=4');
    expect(fresh.body.products.length).toBe(4);
    expect(fresh.body.personalised).toBe(false);
    // Junk input is ignored, never an error.
    expect((await agent().get('/api/recommendations?seen=abc,-1,1e99&limit=999')).status).toBe(200);
    // Signed-in shoppers get suggestions from their own orders.
    const { a } = await loggedIn();
    expect((await a.get('/api/recommendations')).status).toBe(200);
  });
});
