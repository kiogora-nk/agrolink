import type { Request, Response } from 'express';
import type { ClientSession, Types } from 'mongoose';
import { logger } from '../config/logger.js';
import { Product } from '../models/Product.js';
import { POS_PENDING_METHODS, Sale, StockMovement } from '../models/Sale.js';
import { hasPermission } from '../services/rbac.js';
import { company } from '../services/company.js';
import { nextNum } from '../services/counters.js';
import { withTxn } from '../services/txn.js';
import { badRequest, forbidden, HttpError, intParam, notFound } from '../utils/http.js';
import { saleOut } from '../utils/serialize.js';
import { containsRegex } from '../utils/text.js';
import * as v from '../validators/index.js';

const CATALOGUE_LIMIT = 60;
// The shop runs on Kenya time (EAT, UTC+3, no daylight saving): a "day" on the
// till and in the summary is a Nairobi day, not a UTC day.
const KENYA_OFFSET_MS = 3 * 3600 * 1000;
export const kenyaDay = (d = new Date()) => new Date(d.getTime() + KENYA_OFFSET_MS).toISOString().slice(0, 10);

/** Refuse an M-Pesa code already used on another live sale (double counting). */
async function assertCodeUnused(code: string, exceptNum?: number) {
  const other = await Sale.findOne({ paymentReference: code, status: 'completed', paymentStatus: { $ne: 'failed' }, ...(exceptNum ? { num: { $ne: exceptNum } } : {}) }, 'saleNumber').lean();
  if (other) throw badRequest(`M-Pesa code ${code} is already recorded on sale ${other.saleNumber}.`);
}
const SALES_PER_PAGE = 20;

export async function catalogue(req: Request, res: Response) {
  const q = v.posCatalogueQuery.parse(req.query);
  const filter: Record<string, unknown> = { status: 'approved' };
  if (q.search) {
    const rx = containsRegex(q.search);
    filter.$or = [{ name: rx }, { category: rx }, { subCategory: rx }];
  }
  if (q.category) filter.category = q.category;
  const [products, categories] = await Promise.all([
    Product.find(filter, 'num name price stock image category').sort({ name: 1 }).limit(CATALOGUE_LIMIT).lean(),
    Product.distinct('category', { status: 'approved' }),
  ]);
  res.set('Cache-Control', 'private, no-store');
  res.json({
    products: products.map((p) => ({ id: p.num, name: p.name, price: p.price, stock: p.stock ?? 0, image: p.image || '', category: p.category || '' })),
    categories: (categories.filter(Boolean) as string[]).sort(),
    truncated: products.length >= CATALOGUE_LIMIT,
  });
}

/**
 * Record a counter sale. The cart is re-priced from the database (the browser
 * only sends product ids and quantities), stock is decremented conditionally
 * so it can never go negative, and sale + items + stock ledger commit in one
 * transaction. The idempotency key makes a double-tap harmless.
 */
export async function checkout(req: Request, res: Response) {
  const body = v.posCheckoutSchema.parse(req.body);
  const already = await Sale.findOne({ idempotencyKey: body.idempotencyKey }, 'num saleNumber').lean();
  if (already) return res.json({ duplicate: true, sale: { id: already.num, saleNumber: already.saleNumber }, message: `Sale ${already.saleNumber} was already completed.` });

  const cart = new Map<number, number>();
  for (const line of body.cart) {
    const qty = (cart.get(line.id) || 0) + line.qty;
    if (qty > 100000) throw badRequest('A single line cannot exceed 100,000 units.');
    cart.set(line.id, qty);
  }
  const nums = [...cart.keys()];
  const products = await Product.find({ num: { $in: nums } }, '_id num name price status').lean();
  const byNum = new Map(products.map((p) => [p.num, p]));
  for (const n of nums) {
    const p = byNum.get(n);
    if (!p || p.status !== 'approved') throw badRequest('One of the items is no longer on sale. Please refresh the till.');
  }
  const lines = nums.map((n) => {
    const p = byNum.get(n)!;
    const unitPrice = Math.round((p.price || 0) * 100) / 100;
    const quantity = cart.get(n)!;
    return { product: p._id as Types.ObjectId, productNum: n, productName: p.name, unitPrice, quantity, lineTotal: Math.round(unitPrice * quantity * 100) / 100 };
  });
  const subtotal = Math.round(lines.reduce((a, l) => a + l.lineTotal, 0) * 100) / 100;
  // No tax line: the business has not supplied a tax registration or rate.
  const cashPaid = !POS_PENDING_METHODS.includes(body.paymentMethod);
  const cashier = req.user!;
  let tender: { amountTendered: number; changeGiven: number } | null = null;
  if (cashPaid && body.amountTendered !== undefined) {
    const given = Math.round(body.amountTendered * 100) / 100;
    if (given < subtotal) throw badRequest(`Cash received (KES ${given.toLocaleString('en-KE')}) is less than the total (KES ${subtotal.toLocaleString('en-KE')}).`);
    tender = { amountTendered: given, changeGiven: Math.round((given - subtotal) * 100) / 100 };
  }
  const mpesaCode = !cashPaid ? body.paymentReference : undefined;
  if (mpesaCode) await assertCodeUnused(mpesaCode);

  let sale: { num: number; saleNumber: string; paymentStatus: string };
  try {
    sale = await withTxn(async (session?: ClientSession) => {
      const done: Array<{ id: Types.ObjectId; qty: number }> = [];
      try {
        const balances = new Map<string, number>();
        for (const line of lines) {
          const updated = await Product.findOneAndUpdate(
            { _id: line.product, stock: { $gte: line.quantity } },
            { $inc: { stock: -line.quantity } },
            { returnDocument: 'after', session, projection: 'stock' },
          ).lean();
          if (!updated) throw badRequest(`Not enough stock left for ${line.productName}. No sale was recorded.`);
          done.push({ id: line.product, qty: line.quantity });
          balances.set(String(line.product), updated.stock ?? 0);
        }
        const num = await nextNum('sale', session);
        const now = new Date();
        const saleNumber = `POS-${kenyaDay(now).slice(0, 7).replace('-', '')}-${String(num).padStart(5, '0')}`;
        const [created] = await Sale.create(
          [
            {
              num,
              saleNumber,
              cashier: cashier._id,
              customerName: body.customerName,
              customerPhone: body.customerPhone,
              subtotal,
              total: subtotal,
              paymentMethod: body.paymentMethod,
              // Cash is confirmed when taken; M-Pesa waits for an administrator.
              paymentStatus: cashPaid ? 'confirmed' : 'pending',
              status: 'completed',
              notes: body.notes,
              ...(tender ?? {}),
              ...(mpesaCode ? { paymentReference: mpesaCode } : {}),
              idempotencyKey: body.idempotencyKey,
              items: lines,
              ...(cashPaid ? { confirmedAt: now, confirmedBy: cashier._id } : {}),
            },
          ],
          { session },
        );
        await StockMovement.insertMany(
          lines.map((l) => ({
            product: l.product,
            change: -l.quantity,
            reason: 'sale',
            sale: created._id,
            user: cashier._id,
            balanceAfter: balances.get(String(l.product)),
            note: `Sale ${saleNumber}`,
          })),
          { session },
        );
        return { num, saleNumber, paymentStatus: created.paymentStatus };
      } catch (err) {
        if (!session) {
          for (const d of done) await Product.updateOne({ _id: d.id }, { $inc: { stock: d.qty } });
        }
        throw err;
      }
    });
  } catch (err) {
    if (err instanceof HttpError) throw err;
    if ((err as { code?: number }).code === 11000) {
      const winner = await Sale.findOne({ idempotencyKey: body.idempotencyKey }, 'num saleNumber').lean();
      if (winner) return res.json({ duplicate: true, sale: { id: winner.num, saleNumber: winner.saleNumber }, message: `Sale ${winner.saleNumber} was already completed.` });
    }
    logger.error({ err: (err as Error).message }, 'POS checkout failed');
    throw new HttpError(500, 'That sale could not be completed. Nothing was recorded.', 'checkout_failed');
  }
  res.status(201).json({
    sale: { id: sale.num, saleNumber: sale.saleNumber },
    change: tender?.changeGiven ?? null,
    message: sale.paymentStatus === 'pending'
      ? `Sale ${sale.saleNumber} recorded. M-Pesa payment is pending confirmation.`
      : tender && tender.changeGiven > 0
        ? `Sale ${sale.saleNumber} completed. Give change: KES ${tender.changeGiven.toLocaleString('en-KE')}.`
        : `Sale ${sale.saleNumber} completed.`,
  });
}

export async function listSales(req: Request, res: Response) {
  const { page } = v.posSalesQuery.parse(req.query);
  const all = hasPermission(req.user, 'pos.manage');
  const filter = all ? {} : { cashier: req.user!._id };
  const [sales, total] = await Promise.all([
    Sale.find(filter).sort({ createdAt: -1, num: -1 }).skip((page - 1) * SALES_PER_PAGE).limit(SALES_PER_PAGE).populate('cashier', 'username').lean(),
    Sale.countDocuments(filter),
  ]);
  res.json({ sales: sales.map(saleOut), page, pages: Math.max(1, Math.ceil(total / SALES_PER_PAGE)), total, scope: all ? 'all' : 'mine' });
}

async function loadSale(req: Request) {
  const sale = await Sale.findOne({ num: intParam(req.params.id) })
    .populate('cashier', 'username')
    .populate('confirmedBy', 'username')
    .populate('voidedBy', 'username');
  if (!sale) throw notFound('Sale not found.');
  return sale;
}

export async function getSale(req: Request, res: Response) {
  const sale = await loadSale(req);
  const cashierId = String((sale.cashier as unknown as { _id: unknown })?._id ?? sale.cashier);
  if (!hasPermission(req.user, 'pos.manage') && cashierId !== String(req.user!._id)) throw forbidden('You can only view your own sales.');
  const c = company();
  res.json({ sale: saleOut(sale.toObject()), company: { name: c.name, address: c.address, phone: c.phone, email: c.email } });
}

/** No M-Pesa API is wired up, so confirmation is an authorised manual act. */
export async function updatePayment(req: Request, res: Response) {
  const body = v.posPaymentSchema.parse(req.body);
  const sale = await loadSale(req);
  if (sale.status === 'voided') throw badRequest('That sale was voided, so its payment cannot be changed.');
  if (!POS_PENDING_METHODS.includes(sale.paymentMethod)) throw badRequest('Only pending mobile-money payments need confirming.');
  sale.confirmedAt = new Date();
  sale.confirmedBy = req.user!._id;
  if (body.action === 'confirm') {
    await assertCodeUnused(body.paymentReference, sale.num);
    sale.paymentReference = body.paymentReference;
    sale.paymentStatus = 'confirmed';
  } else {
    sale.paymentStatus = 'failed';
  }
  await sale.save();
  logger.info({ sale: sale.saleNumber, by: req.user!.username, action: body.action }, 'POS payment updated');
  res.json({ message: body.action === 'confirm' ? `Payment for ${sale.saleNumber} confirmed.` : `Payment for ${sale.saleNumber} marked as failed.` });
}

/** Reverse a sale without deleting it: stock goes back through the ledger. */
export async function voidSale(req: Request, res: Response) {
  const { reason } = v.posVoidSchema.parse(req.body);
  const num = intParam(req.params.id);
  try {
    await withTxn(async (session) => {
      // Flip the status first and conditionally: two voids cannot both win.
      const sale = await Sale.findOneAndUpdate(
        { num, status: 'completed' },
        { $set: { status: 'voided', voidedAt: new Date(), voidedBy: req.user!._id, voidReason: reason } },
        { returnDocument: 'after', session },
      );
      if (!sale) {
        const exists = await Sale.exists({ num }).session(session ?? null);
        throw exists ? badRequest('That sale has already been voided.') : notFound('Sale not found.');
      }
      for (const item of sale.items) {
        const p = await Product.findOneAndUpdate({ _id: item.product }, { $inc: { stock: item.quantity } }, { returnDocument: 'after', session, projection: 'stock' }).lean();
        await StockMovement.create(
          [{ product: item.product, change: item.quantity, reason: 'void', sale: sale._id, user: req.user!._id, balanceAfter: p?.stock, note: `Void ${sale.saleNumber}: ${reason.slice(0, 150)}` }],
          { session },
        );
      }
    });
  } catch (err) {
    if (err instanceof HttpError) throw err;
    logger.error({ err: (err as Error).message, sale: num }, 'POS void failed');
    throw new HttpError(500, 'The sale could not be voided. Nothing was changed.', 'void_failed');
  }
  res.json({ message: `Sale voided and stock returned.` });
}

export async function summary(req: Request, res: Response) {
  const q = v.posSummaryQuery.parse(req.query);
  const day = q.date || kenyaDay();
  const start = new Date(`${day}T00:00:00.000+03:00`);
  if (Number.isNaN(start.getTime())) throw badRequest('That date could not be read.');
  const end = new Date(start.getTime() + 86400000);
  const window = { createdAt: { $gte: start, $lt: end } };
  const [totals, byMethod, byCashier, bestSellers] = await Promise.all([
    Sale.aggregate<{ _id: { status: string; payment: string }; n: number; v: number }>([
      { $match: window },
      { $group: { _id: { status: '$status', payment: '$paymentStatus' }, n: { $sum: 1 }, v: { $sum: '$total' } } },
    ]),
    Sale.aggregate<{ _id: string; n: number; v: number }>([
      { $match: { ...window, status: 'completed' } },
      { $group: { _id: '$paymentMethod', n: { $sum: 1 }, v: { $sum: '$total' } } },
      { $sort: { v: -1 } },
    ]),
    Sale.aggregate<{ _id: string; n: number; v: number }>([
      { $match: { ...window, status: 'completed' } },
      { $group: { _id: '$cashier', n: { $sum: 1 }, v: { $sum: '$total' } } },
      { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'u', pipeline: [{ $project: { username: 1 } }] } },
      { $project: { _id: { $ifNull: [{ $first: '$u.username' }, 'Unknown'] }, n: 1, v: 1 } },
      { $sort: { v: -1 } },
    ]),
    Sale.aggregate<{ _id: string; units: number; v: number }>([
      { $match: { ...window, status: 'completed' } },
      { $unwind: '$items' },
      { $group: { _id: '$items.productName', units: { $sum: '$items.quantity' }, v: { $sum: '$items.lineTotal' } } },
      { $sort: { units: -1 } },
      { $limit: 10 },
    ]),
  ]);
  const sum = (pred: (k: { status: string; payment: string }) => boolean) =>
    totals.filter((t) => pred(t._id)).reduce((a, t) => ({ count: a.count + t.n, value: a.value + t.v }), { count: 0, value: 0 });
  res.json({
    day,
    timezone: 'Africa/Nairobi',
    completed: sum((k) => k.status === 'completed'),
    paid: sum((k) => k.status === 'completed' && k.payment === 'confirmed'),
    pending: sum((k) => k.status === 'completed' && k.payment === 'pending'),
    failed: sum((k) => k.status === 'completed' && k.payment === 'failed'),
    voided: sum((k) => k.status === 'voided'),
    byMethod: byMethod.map((m) => ({ method: m._id, count: m.n, value: m.v })),
    byCashier: byCashier.map((c) => ({ username: c._id, count: c.n, value: c.v })),
    bestSellers: bestSellers.map((b) => ({ name: b._id, units: b.units, value: b.v })),
  });
}
