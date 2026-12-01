import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env.js';
import { Notification } from '../src/models/misc.js';
import { SubscriptionAudit, SubscriptionSettings, SubscriptionTransaction, UserSubscription } from '../src/models/Subscription.js';
import { invalidateSettings, subscriptionTick } from '../src/services/subscriptions.js';
import { agent, loggedIn, makeProduct, startDb, stopDb } from './helpers.js';

beforeAll(startDb);
afterAll(stopDb);
afterEach(() => vi.unstubAllGlobals());

const plan = (price: number, extra: Record<string, unknown> = {}) => ({
  planName: 'BioFresh Access', description: 'Why we charge', benefits: ['Order fresh fruit', 'Priority delivery'],
  price, currency: 'KES', durationDays: 30, gracePeriodDays: 0, renewalReminderDays: 3, enforcement: 'block', ...extra,
});
let n = 0;
const order = (a: ReturnType<typeof agent>, productId: number) =>
  a.post('/api/orders').send({ productId, quantity: 1, deliveryAddress: 'Plot 1', deliveryPhone: '0712345678', idempotencyKey: `sub-order-${++n}-xxxxxxxx` });
const listProduct = (a: ReturnType<typeof agent>) => a.post('/api/products').field('name', `Sub Product ${++n}`).field('price', '99').field('category', 'fruits');

/** A fake Safaricom: OAuth, STK push and STK query answers. */
function fakeMpesa(query: { ResultCode?: string; errorCode?: string } = { ResultCode: '0' }) {
  let seq = 0;
  const fake = vi.fn(async (url: string) => {
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/oauth/')) return json({ access_token: 'tok', expires_in: '3599' });
    if (url.includes('/stkpush/v1/processrequest')) return json({ ResponseCode: '0', MerchantRequestID: `m-${++seq}`, CheckoutRequestID: `ws_CO_${Date.now()}_${seq}`, CustomerMessage: 'ok' });
    if (url.includes('/stkpushquery/')) return query.errorCode ? json({ errorCode: query.errorCode, errorMessage: 'The transaction is being processed' }, 500) : json({ ResponseCode: '0', ResultCode: query.ResultCode, ResultDesc: 'done' });
    throw new Error(`unexpected fetch ${url}`);
  });
  vi.stubGlobal('fetch', fake);
  return fake;
}
const configureMpesa = () => Object.assign(env, { MPESA_CONSUMER_KEY: 'k', MPESA_CONSUMER_SECRET: 's', MPESA_SHORTCODE: '174379', MPESA_PASSKEY: 'pk', MPESA_CALLBACK_TOKEN: 'cb-token-0123456789abcdef', MPESA_TYPE: 'paybill' });
const callback = (checkoutRequestId: string, code: number, meta: Record<string, unknown> = {}) => ({
  Body: { stkCallback: { MerchantRequestID: 'm', CheckoutRequestID: checkoutRequestId, ResultCode: code, ResultDesc: code ? 'Cancelled' : 'Success',
    CallbackMetadata: { Item: Object.entries(meta).map(([Name, Value]) => ({ Name, Value })) } } },
});

describe('subscriptions', () => {
  it('starts OFF: nothing visible, nothing enforced, normal marketplace', async () => {
    const chief = await loggedIn('chief_admin');
    const buyer = await loggedIn('customer');
    const seller = await loggedIn('farmer');
    const p = await makeProduct({ stock: 50 });
    const o = await chief.a.get('/api/chief/subscriptions');
    expect(o.status).toBe(200);
    expect(o.body.settings.enabled).toBe(false);
    expect(o.body.settings.buyer.active).toBe(false);
    expect(o.body.settings.seller.active).toBe(false);
    expect(o.body.payments.configured).toBe(false);
    expect((await buyer.a.get('/api/subscription')).body).toEqual({ visible: false });
    expect((await seller.a.get('/api/subscription')).body).toEqual({ visible: false });
    expect((await order(buyer.a, p.num)).status).toBe(201);
    expect((await listProduct(seller.a)).status).toBe(201);
    // The public config never mentions subscriptions.
    expect(JSON.stringify((await agent().get('/api/config')).body)).not.toMatch(/subscri/i);
  });

  it('only the chief admin can configure; saving prices keeps them hidden', async () => {
    const chief = await loggedIn('chief_admin');
    const admin = await loggedIn('admin');
    const buyer = await loggedIn('customer');
    expect((await admin.a.put('/api/chief/subscriptions/settings').send({ buyer: plan(100), seller: plan(200) })).status).toBe(403);
    expect((await buyer.a.post('/api/chief/subscriptions/activate').send({ audience: 'buyer', confirm: true })).status).toBe(403);
    const bad = await chief.a.put('/api/chief/subscriptions/settings').send({ buyer: plan(-5), seller: plan(200) });
    expect(bad.status).toBe(400);
    const saved = await chief.a.put('/api/chief/subscriptions/settings').send({ buyer: plan(150), seller: plan(500, { planName: 'BioFresh Seller Access' }) });
    expect(saved.status).toBe(200);
    expect(saved.body.message).toMatch(/remain OFF/);
    expect(saved.body.settings.buyer.price).toBe(150);
    expect(saved.body.settings.seller.price).toBe(500);
    expect(saved.body.settings.enabled).toBe(false);
    expect((await buyer.a.get('/api/subscription')).body.visible).toBe(false);
    const log = await chief.a.get('/api/chief/subscriptions/audit');
    expect(log.body.entries[0].action).toBe('save_config');
    expect(log.body.entries[0].before.buyer.price).toBe(0);
    expect(log.body.entries[0].after.buyer.price).toBe(150);
  });

  it('activates buyers only: buyers see it and are enforced, sellers untouched, staff exempt', async () => {
    const chief = await loggedIn('chief_admin');
    const buyer = await loggedIn('customer');
    const seller = await loggedIn('farmer');
    const admin = await loggedIn('admin');
    const p = await makeProduct({ stock: 50 });
    expect((await chief.a.post('/api/chief/subscriptions/activate').send({ audience: 'buyer' })).status).toBe(400); // no confirmation
    const act = await chief.a.post('/api/chief/subscriptions/activate').send({ audience: 'buyer', confirm: true });
    expect(act.status).toBe(200);
    expect(act.body.notified.buyer).toBeGreaterThan(0);
    expect(await Notification.countDocuments({ user: buyer.user._id, type: 'subscription', title: /Buyer subscriptions are now active/ })).toBe(1);
    expect(await Notification.countDocuments({ user: seller.user._id, type: 'subscription' })).toBe(0);

    const mine = await buyer.a.get('/api/subscription');
    expect(mine.body.visible).toBe(true);
    expect(mine.body.plan.price).toBe(150);
    expect(mine.body.access.blocked).toBe(true); // grace period 0
    const refused = await order(buyer.a, p.num);
    expect(refused.status).toBe(402);
    expect(refused.body.error.code).toBe('subscription_required');
    // Essential functions are never blocked.
    expect((await buyer.a.get('/api/dashboard')).status).toBe(200);
    expect((await buyer.a.get('/api/notifications')).status).toBe(200);
    expect((await buyer.a.get('/api/orders/mine')).status).toBe(200);

    expect((await seller.a.get('/api/subscription')).body.visible).toBe(false);
    expect((await listProduct(seller.a)).status).toBe(201);
    expect((await order(admin.a, p.num)).status).toBe(201); // staff are never charged
  });

  it('honours the grace period and the notify-only policy without a redeploy', async () => {
    const chief = await loggedIn('chief_admin');
    const buyer = await loggedIn('customer');
    const p = await makeProduct({ stock: 50 });
    await chief.a.put('/api/chief/subscriptions/settings').send({ buyer: plan(150, { gracePeriodDays: 7 }), seller: plan(500) });
    expect((await order(buyer.a, p.num)).status).toBe(201);
    expect((await buyer.a.get('/api/subscription')).body.access.graceUntil).toBeTruthy();
    await chief.a.put('/api/chief/subscriptions/settings').send({ buyer: plan(150, { enforcement: 'notify' }), seller: plan(500) });
    expect((await order(buyer.a, p.num)).status).toBe(201);
    await chief.a.put('/api/chief/subscriptions/settings').send({ buyer: plan(150), seller: plan(500) });
    expect((await order(buyer.a, p.num)).status).toBe(402);
  });

  it('refuses online payment honestly while M-Pesa is not configured', async () => {
    const buyer = await loggedIn('customer');
    const r = await buyer.a.post('/api/subscription/checkout').send({ phone: '0712345678', idempotencyKey: 'sub-pay-000001' });
    expect(r.status).toBe(503);
    expect(r.body.error.code).toBe('payments_unavailable');
  });

  it('activates only after Safaricom confirms; duplicate callbacks and reused receipts change nothing', async () => {
    configureMpesa();
    invalidateSettings();
    const chief = await loggedIn('chief_admin');
    const buyer = await loggedIn('customer');
    const p = await makeProduct({ stock: 50 });
    fakeMpesa({ ResultCode: '0' });
    const start = await buyer.a.post('/api/subscription/checkout').send({ phone: '0712 345 678', idempotencyKey: 'sub-pay-000002' });
    expect(start.status).toBe(201);
    const txn = await SubscriptionTransaction.findById(start.body.transaction.id).lean();
    expect(txn!.status).toBe('pending');
    expect(txn!.phone).toBe('254712345678');
    expect(txn!.amount).toBe(150);
    // Nothing is active yet, whatever the browser thinks.
    expect((await order(buyer.a, p.num)).status).toBe(402);
    // A second request inside 2 minutes is refused (no double charge).
    expect((await buyer.a.post('/api/subscription/checkout').send({ phone: '0712345678', idempotencyKey: 'sub-pay-000003' })).status).toBe(400);

    // Wrong token: not found, nothing changes.
    expect((await agent().post('/api/payments/mpesa/callback/wrong-token-0000000').send(callback(txn!.checkoutRequestId!, 0))).status).toBe(404);
    // Real callback (no CSRF header, no cookie - just like Safaricom).
    const cb = await agent().post(`/api/payments/mpesa/callback/${env.MPESA_CALLBACK_TOKEN}`).unset('x-requested-with').send(callback(txn!.checkoutRequestId!, 0, { Amount: 150, MpesaReceiptNumber: 'SKA1B2C3D4', PhoneNumber: 254712345678 }));
    expect(cb.status).toBe(200);
    expect(cb.body.ResultCode).toBe(0);
    const paid = await SubscriptionTransaction.findById(txn!._id).lean();
    expect(paid!.status).toBe('success');
    expect(paid!.mpesaReceipt).toBe('SKA1B2C3D4');
    const sub = await UserSubscription.findById(paid!.subscription).lean();
    expect(sub!.status).toBe('active');
    expect(sub!.expiresAt!.getTime() - sub!.startAt!.getTime()).toBe(30 * 86400000);
    expect((await order(buyer.a, p.num)).status).toBe(201);
    const view = await buyer.a.get('/api/subscription');
    expect(view.body.access.active).toBe(true);
    expect(view.body.transactions[0].receipt).toBe('SKA1B2C3D4');

    // Same callback again: no second period.
    await agent().post(`/api/payments/mpesa/callback/${env.MPESA_CALLBACK_TOKEN}`).unset('x-requested-with').send(callback(txn!.checkoutRequestId!, 0, { Amount: 150, MpesaReceiptNumber: 'SKA1B2C3D4' }));
    expect(await UserSubscription.countDocuments({ user: buyer.user._id, paymentStatus: 'paid' })).toBe(1);

    // Another user's payment cannot reuse that receipt.
    const other = await loggedIn('customer');
    const s2 = await other.a.post('/api/subscription/checkout').send({ phone: '0722000111', idempotencyKey: 'sub-pay-000004' });
    const t2 = await SubscriptionTransaction.findById(s2.body.transaction.id).lean();
    await agent().post(`/api/payments/mpesa/callback/${env.MPESA_CALLBACK_TOKEN}`).unset('x-requested-with').send(callback(t2!.checkoutRequestId!, 0, { Amount: 150, MpesaReceiptNumber: 'SKA1B2C3D4' }));
    expect((await SubscriptionTransaction.findById(t2!._id).lean())!.status).toBe('failed');
    expect((await other.a.get('/api/subscription')).body.access.active).toBe(false);

    // Analytics count verified money only.
    const stats = await chief.a.get('/api/chief/subscriptions/analytics');
    expect(stats.body.revenue.buyer).toBe(150);
    expect(stats.body.revenue.seller).toBe(0);
    expect(stats.body.subscribedBuyers).toBe(1);
    expect(stats.body.trend.length).toBe(1);
  });

  it('rejects an underpaid callback and leaves unconfirmed payments pending', async () => {
    const buyer = await loggedIn('customer');
    fakeMpesa({ errorCode: '500.001.1001' }); // Safaricom: still processing
    const s = await buyer.a.post('/api/subscription/checkout').send({ phone: '0711222333', idempotencyKey: 'sub-pay-000005' });
    const t = await SubscriptionTransaction.findById(s.body.transaction.id).lean();
    await agent().post(`/api/payments/mpesa/callback/${env.MPESA_CALLBACK_TOKEN}`).unset('x-requested-with').send(callback(t!.checkoutRequestId!, 0, { Amount: 10, MpesaReceiptNumber: 'SKZZ999888' }));
    expect((await SubscriptionTransaction.findById(t!._id).lean())!.status).toBe('failed');

    const buyer2 = await loggedIn('customer');
    const s2 = await buyer2.a.post('/api/subscription/checkout').send({ phone: '0711222444', idempotencyKey: 'sub-pay-000006' });
    const t2 = await SubscriptionTransaction.findById(s2.body.transaction.id).lean();
    await agent().post(`/api/payments/mpesa/callback/${env.MPESA_CALLBACK_TOKEN}`).unset('x-requested-with').send(callback(t2!.checkoutRequestId!, 0, { Amount: 150, MpesaReceiptNumber: 'SKYY111222' }));
    // Safaricom has not confirmed yet: still pending, not active.
    expect((await SubscriptionTransaction.findById(t2!._id).lean())!.status).toBe('pending');
    expect((await buyer2.a.get('/api/subscription')).body.access.active).toBe(false);
    // The customer cancelling on the phone.
    const buyer3 = await loggedIn('customer');
    const s3 = await buyer3.a.post('/api/subscription/checkout').send({ phone: '0711222555', idempotencyKey: 'sub-pay-000007' });
    const t3 = await SubscriptionTransaction.findById(s3.body.transaction.id).lean();
    await agent().post(`/api/payments/mpesa/callback/${env.MPESA_CALLBACK_TOKEN}`).unset('x-requested-with').send(callback(t3!.checkoutRequestId!, 1032));
    expect((await SubscriptionTransaction.findById(t3!._id).lean())!.status).toBe('cancelled');
  });

  it('records a manual payment once, renews from the current expiry, expires and reminds', async () => {
    const chief = await loggedIn('chief_admin');
    const buyer = await loggedIn('customer');
    const uname = (await buyer.a.get('/api/auth/me')).body.user.username;
    const first = await chief.a.post('/api/chief/subscriptions/manual-payment').send({ username: uname, receipt: 'qwe123rty9' });
    expect(first.status).toBe(201);
    expect((await chief.a.post('/api/chief/subscriptions/manual-payment').send({ username: uname, receipt: 'QWE123RTY9' })).status).toBe(400);
    const second = await chief.a.post('/api/chief/subscriptions/manual-payment').send({ username: uname, receipt: 'QWE123RTY0' });
    expect(second.status).toBe(201);
    const periods = await UserSubscription.find({ user: buyer.user._id, paymentStatus: 'paid' }).sort({ startAt: 1 }).lean();
    expect(periods).toHaveLength(2);
    expect(periods[1].startAt!.getTime()).toBe(periods[0].expiresAt!.getTime()); // no paid day lost

    // Reminder 3 days before the end of the LAST period only.
    await subscriptionTick(new Date(periods[1].expiresAt!.getTime() - 2 * 86400000));
    expect(await Notification.countDocuments({ user: buyer.user._id, title: 'Subscription renewal reminder' })).toBe(1);
    // After both periods end: expired, notified, enforced again (grace 0).
    await subscriptionTick(new Date(periods[1].expiresAt!.getTime() + 1000));
    expect(await UserSubscription.countDocuments({ user: buyer.user._id, status: 'expired' })).toBe(2);
    expect(await Notification.countDocuments({ user: buyer.user._id, title: 'Subscription expired' })).toBeGreaterThan(0);
    expect((await chief.a.get('/api/chief/subscriptions/subscribers?status=all&q=' + uname)).body.total).toBe(2);
    const audit = await SubscriptionAudit.find({ action: 'manual_payment' }).lean();
    expect(audit.length).toBe(2);
  });

  it('activates sellers independently, then deactivation restores normal access and keeps everything', async () => {
    const chief = await loggedIn('chief_admin');
    const seller = await loggedIn('farmer');
    const buyer = await loggedIn('customer');
    const p = await makeProduct({ stock: 50 });
    expect((await chief.a.post('/api/chief/subscriptions/activate').send({ audience: 'seller', confirm: true })).status).toBe(200);
    expect((await listProduct(seller.a)).status).toBe(402);
    expect((await seller.a.get('/api/subscription')).body.plan.price).toBe(500);
    const both = await chief.a.post('/api/chief/subscriptions/activate').send({ audience: 'both', confirm: true });
    expect(both.body.message).toMatch(/Already active/);

    const off = await chief.a.post('/api/chief/subscriptions/deactivate').send({ audience: 'all' });
    expect(off.status).toBe(200);
    expect((await listProduct(seller.a)).status).toBe(201);
    expect((await order(buyer.a, p.num)).status).toBe(201);
    expect((await buyer.a.get('/api/subscription')).body).toEqual({ visible: false });
    const s = await SubscriptionSettings.findById('global').lean();
    expect(s!.buyer!.price).toBe(150);
    expect(s!.seller!.price).toBe(500);
    expect(await UserSubscription.countDocuments({ paymentStatus: 'paid' })).toBeGreaterThan(0);
    const log = await chief.a.get('/api/chief/subscriptions/audit');
    expect(log.body.entries.map((e: { action: string }) => e.action)).toEqual(expect.arrayContaining(['activate', 'deactivate', 'save_config', 'manual_payment']));
    expect(log.body.entries[0].admin).toBeTruthy();
  });
});
