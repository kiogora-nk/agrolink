import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { kenyaDay } from '../src/controllers/pos.controller.js';
import { Product } from '../src/models/Product.js';
import { Sale } from '../src/models/Sale.js';
import { loggedIn, makeProduct, startDb, stopDb } from './helpers.js';

beforeAll(startDb);
afterAll(stopDb);

describe('till: cash, change, M-Pesa codes, bulk quantities, Kenya day', () => {
  it('records cash received and the change; refuses too little cash', async () => {
    const cashier = await loggedIn('cashier');
    const p = await makeProduct({ price: 280, stock: 10 });
    const short = await cashier.a.post('/api/pos/checkout').send({ idempotencyKey: 'till-key-0001', paymentMethod: 'cash', amountTendered: 500, cart: [{ id: p.num, qty: 2 }] });
    expect(short.status).toBe(400);
    expect(short.body.error.message).toMatch(/less than the total/);
    expect((await Product.findById(p._id).lean())!.stock).toBe(10);
    const ok = await cashier.a.post('/api/pos/checkout').send({ idempotencyKey: 'till-key-0002', paymentMethod: 'cash', amountTendered: '1000', cart: [{ id: p.num, qty: 2 }] });
    expect(ok.status).toBe(201);
    expect(ok.body.change).toBe(440);
    expect(ok.body.message).toMatch(/Give change: KES 440/);
    const sale = await Sale.findOne({ num: ok.body.sale.id }).lean();
    expect(sale!.amountTendered).toBe(1000);
    expect(sale!.changeGiven).toBe(440);
    const view = await cashier.a.get(`/api/pos/sales/${ok.body.sale.id}`);
    expect(view.body.sale.changeGiven).toBe(440);
  });

  it('sells more than 1000 units on one line', async () => {
    const cashier = await loggedIn('cashier');
    const p = await makeProduct({ price: 10, stock: 20000 });
    const res = await cashier.a.post('/api/pos/checkout').send({ idempotencyKey: 'till-key-0003', paymentMethod: 'cash', cart: [{ id: p.num, qty: 15000 }] });
    expect(res.status).toBe(201);
    expect((await Product.findById(p._id).lean())!.stock).toBe(5000);
  });

  it('keeps the M-Pesa code from the till, still pending, and refuses reusing a code', async () => {
    const cashier = await loggedIn('cashier');
    const admin = await loggedIn('admin');
    const p = await makeProduct({ price: 100, stock: 10 });
    const bad = await cashier.a.post('/api/pos/checkout').send({ idempotencyKey: 'till-key-0004', paymentMethod: 'mpesa', paymentReference: 'x1', cart: [{ id: p.num, qty: 1 }] });
    expect(bad.status).toBe(400);
    const first = await cashier.a.post('/api/pos/checkout').send({ idempotencyKey: 'till-key-0005', paymentMethod: 'mpesa', paymentReference: ' rf12ab34cd ', cart: [{ id: p.num, qty: 1 }] });
    expect(first.status).toBe(201);
    const s1 = await Sale.findOne({ num: first.body.sale.id }).lean();
    expect(s1!.paymentReference).toBe('RF12AB34CD');
    expect(s1!.paymentStatus).toBe('pending');
    const reuse = await cashier.a.post('/api/pos/checkout').send({ idempotencyKey: 'till-key-0006', paymentMethod: 'mpesa', paymentReference: 'RF12AB34CD', cart: [{ id: p.num, qty: 1 }] });
    expect(reuse.status).toBe(400);
    expect(reuse.body.error.message).toMatch(/already recorded/);
    // A second sale cannot be confirmed with the first sale's code either.
    const second = await cashier.a.post('/api/pos/checkout').send({ idempotencyKey: 'till-key-0007', paymentMethod: 'mpesa', cart: [{ id: p.num, qty: 1 }] });
    expect((await admin.a.post(`/api/pos/sales/${second.body.sale.id}/payment`).send({ action: 'confirm', paymentReference: 'RF12AB34CD' })).status).toBe(400);
    // Confirming the first sale with its own code is fine.
    expect((await admin.a.post(`/api/pos/sales/${first.body.sale.id}/payment`).send({ action: 'confirm', paymentReference: 'RF12AB34CD' })).status).toBe(200);
  });

  it('counts the day in Kenya time', async () => {
    expect(kenyaDay(new Date('2026-12-01T22:30:00Z'))).toBe('2026-12-02');
    expect(kenyaDay(new Date('2026-12-01T20:59:00Z'))).toBe('2026-12-01');
    const admin = await loggedIn('admin');
    const p = await makeProduct({ price: 70, stock: 5 });
    const res = await admin.a.post('/api/pos/checkout').send({ idempotencyKey: 'till-key-0008', paymentMethod: 'cash', cart: [{ id: p.num, qty: 1 }] });
    // 22:30 UTC on 1 Dec is 01:30 on 2 Dec in Nairobi: it belongs to 2 Dec.
    await Sale.collection.updateOne({ num: res.body.sale.id }, { $set: { createdAt: new Date('2026-12-01T22:30:00Z') } });
    const dec2 = await admin.a.get('/api/pos/summary?date=2026-12-02');
    const dec1 = await admin.a.get('/api/pos/summary?date=2026-12-01');
    expect(dec2.body.timezone).toBe('Africa/Nairobi');
    expect(dec2.body.bestSellers.some((b: { name: string }) => b.name === p.name)).toBe(true);
    expect(dec1.body.bestSellers.some((b: { name: string }) => b.name === p.name)).toBe(false);
  });
});
