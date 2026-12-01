import type { Request, Response } from 'express';
import { isValidObjectId } from 'mongoose';
import { logger } from '../config/logger.js';
import { ErrorReport, Notification, Review, TrainingSession } from '../models/misc.js';
import { Order } from '../models/Order.js';
import { Product } from '../models/Product.js';
import { hasPermission } from '../services/rbac.js';
import { sessionUser } from '../middleware/auth.js';
import { company } from '../services/company.js';
import { nextNum } from '../services/counters.js';
import { sendEmail } from '../services/email.js';
import { logErrorReport } from '../services/errorReports.js';
import { saveUploadedImage } from '../services/images.js';
import { adminEmails, notifyAdmins } from '../services/notify.js';
import { receiptPdf, receiptQrDataUri, type OrderLike } from '../services/pdf.js';
import { clearSitemapCache } from '../services/seo.js';
import { withTxn } from '../services/txn.js';
import { badRequest, conflict, forbidden, HttpError, intParam, notFound } from '../utils/http.js';
import { notificationOut, orderOut } from '../utils/serialize.js';
import { money } from '../utils/text.js';
import * as v from '../validators/index.js';
import { applyProductForm } from './productForm.js';

export async function dashboard(req: Request, res: Response) {
  const uid = req.user!._id;
  const [orders, reviews, training, unread, recentOrders, alerts, openIssues] = await Promise.all([
    Order.countDocuments({ user: uid }),
    Review.countDocuments({ user: uid }),
    TrainingSession.countDocuments({ user: uid }),
    Notification.countDocuments({ user: uid, read: false }),
    Order.find({ user: uid }).sort({ createdAt: -1 }).limit(5).lean(),
    Notification.find({ user: uid, read: false }).sort({ createdAt: -1 }).limit(5).lean(),
    ErrorReport.find({ user: uid, status: 'open' }, 'reference createdAt').sort({ createdAt: -1 }).limit(10).lean(),
  ]);
  res.set('Cache-Control', 'private, no-store');
  res.json({
    stats: { orders, reviews, training, notifications: unread },
    orders: recentOrders.map(orderOut),
    alerts: alerts.map(notificationOut),
    openIssues: openIssues.map((i) => ({ reference: i.reference, createdAt: i.createdAt })),
  });
}

export async function updateProfile(req: Request, res: Response) {
  const body = v.profileSchema.parse(req.body);
  const saved = await saveUploadedImage(req.file);
  const user = req.user!;
  user.phone = body.phone ?? '';
  user.location = body.location ?? '';
  user.bio = body.bio ?? '';
  if (saved) user.avatar = saved.ref;
  await user.save();
  res.json({ user: sessionUser(user), message: 'Profile updated.' });
}

export async function myOrders(req: Request, res: Response) {
  const orders = await Order.find({ user: req.user!._id }).sort({ createdAt: -1 }).limit(500).lean();
  res.set('Cache-Control', 'private, no-store');
  res.json({ orders: orders.map(orderOut) });
}

async function loadOwnOrder(req: Request) {
  const num = intParam(req.params.id);
  const order = await Order.findOne({ num }).populate('user', 'username email phone location').lean();
  if (!order) throw notFound('That order was not found.');
  const ownerId = String((order.user as { _id?: unknown })?._id ?? order.user);
  if (ownerId !== String(req.user!._id) && !hasPermission(req.user, 'orders.manage')) throw forbidden('Unauthorized.');
  return order;
}

const asOrderLike = (o: Awaited<ReturnType<typeof loadOwnOrder>>): OrderLike =>
  ({ ...o, user: o.user as unknown as OrderLike['user'] }) as OrderLike;

export async function orderReceipt(req: Request, res: Response) {
  const order = await loadOwnOrder(req);
  const c = company();
  res.set('Cache-Control', 'private, no-store');
  res.json({
    order: orderOut(order),
    qr: await receiptQrDataUri(asOrderLike(order)),
    company: { name: c.name, address: c.address, phone: c.phone, email: c.email },
  });
}

export async function orderReceiptPdf(req: Request, res: Response) {
  const order = await loadOwnOrder(req);
  const pdf = await receiptPdf(asOrderLike(order));
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename="receipt_${order.receiptNumber || order.num}.pdf"`,
    'Cache-Control': 'private, no-store',
  });
  res.send(pdf);
}

const receiptNumberFor = (num: number, at = new Date()) =>
  `BIO-${at.getUTCFullYear()}${String(at.getUTCMonth() + 1).padStart(2, '0')}-${String(num).padStart(4, '0')}`;

/**
 * Place an order. Guarantees carried over from the Flask version:
 *  1. A saved order is never reported as a failure: everything after the
 *     commit (notifications, PDF, email) runs in the background.
 *  2. Stock cannot be oversold: the decrement is one conditional update
 *     (stock >= quantity) inside the same transaction as the insert.
 *  3. A double-tap, refresh or retry cannot create a second order: the
 *     one-shot token is unique in the database.
 */
export async function placeOrder(req: Request, res: Response) {
  const body = v.orderSchema.parse(req.body);
  const user = req.user!;
  const key = body.idempotencyKey;

  if (key) {
    const already = await Order.findOne({ idempotencyKey: key }, 'num orderNumber user').lean();
    if (already) {
      if (String(already.user) !== String(user._id)) throw conflict('That order token was already used. Please reload the page.');
      return res.json({ duplicate: true, order: { id: already.num, orderNumber: already.orderNumber }, message: 'We already received this order - you have not been charged twice.' });
    }
  }

  const product = await Product.findOne({ num: body.productId }, '_id num name price stock status').lean();
  if (!product || product.status !== 'approved') throw notFound('That product is not available.');
  if ((product.stock ?? 0) <= 0) throw badRequest('This product is out of stock.');
  if (body.quantity > (product.stock ?? 0)) throw badRequest(`Only ${product.stock} units available.`);

  let created: { num: number; orderNumber: string; receiptNumber: string; totalPrice: number } | null = null;
  try {
    created = await withTxn(async (session) => {
      const reserved = await Product.findOneAndUpdate(
        { _id: product._id, status: 'approved', stock: { $gte: body.quantity } },
        { $inc: { stock: -body.quantity } },
        { returnDocument: 'after', session, projection: 'price name num stock' },
      ).lean();
      if (!reserved) {
        const fresh = await Product.findById(product._id, 'stock').session(session ?? null).lean();
        throw badRequest(`Only ${fresh?.stock ?? 0} units available.`);
      }
      try {
        const num = await nextNum('order', session);
        const now = new Date();
        const doc = {
          num,
          orderNumber: `ORD-${String(num).padStart(5, '0')}`,
          receiptNumber: receiptNumberFor(num, now),
          user: user._id,
          product: product._id,
          productName: reserved.name,
          productNum: reserved.num,
          // Priced from the product row, never from the browser.
          unitPrice: reserved.price,
          quantity: body.quantity,
          totalPrice: Math.round(reserved.price * body.quantity * 100) / 100,
          deliveryAddress: body.deliveryAddress,
          deliveryPhone: body.deliveryPhone,
          notes: body.notes,
          idempotencyKey: key,
        };
        await Order.create([doc], { session });
        return doc;
      } catch (err) {
        // Without a transaction, put the reserved units back ourselves.
        if (!session) await Product.updateOne({ _id: product._id }, { $inc: { stock: body.quantity } });
        throw err;
      }
    });
  } catch (err) {
    if (err instanceof HttpError) throw err;
    if ((err as { code?: number }).code === 11000 && key) {
      const winner = await Order.findOne({ idempotencyKey: key }, 'num orderNumber').lean();
      if (winner) {
        return res.json({ duplicate: true, order: { id: winner.num, orderNumber: winner.orderNumber }, message: 'We already received this order - you have not been charged twice.' });
      }
    }
    logger.error({ err: (err as Error).message, product: body.productId, user: String(user._id) }, 'Order commit failed');
    throw new HttpError(500, 'We could not save your order, so you have not been charged. Please try again.', 'order_failed');
  }

  const order = created!;
  // The order is durable from here on; nothing below may turn it into an error.
  void notifyNewOrder(order.num).catch((err) => logger.error({ err: err.message, order: order.num }, 'Post-order notification failed'));
  clearSitemapCache();
  res.status(201).json({
    order: { id: order.num, orderNumber: order.orderNumber, receiptNumber: order.receiptNumber },
    message: `Order placed successfully! Your reference is ${order.orderNumber}. We have received it and will be in touch shortly.`,
  });
}

async function notifyNewOrder(num: number) {
  const order = await Order.findOne({ num }).populate('user', 'username email phone').lean();
  if (!order) return;
  const u = order.user as unknown as { username: string; email: string } | null;
  await notifyAdmins(
    'New order placed',
    `${u?.username || 'A customer'} ordered ${order.quantity} x ${order.productName} (KES ${money(order.totalPrice)}).`,
    'order',
  );
  const like = { ...order, user: u } as unknown as OrderLike;
  let attachments: { filename: string; content: Buffer; contentType: string }[] = [];
  try {
    attachments = [{ filename: `receipt_${order.receiptNumber || order.num}.pdf`, content: await receiptPdf(like), contentType: 'application/pdf' }];
  } catch (err) {
    logger.error({ err: (err as Error).message }, 'Receipt PDF build failed');
  }
  const name = company().name;
  const ref = order.receiptNumber || String(order.num);
  await sendEmail({
    subject: `New order ${order.orderNumber || ref}`,
    to: await adminEmails(),
    text:
      `A new order has been placed on ${name}.\n\nOrder: ${ref}\nCustomer: ${u?.username} (${u?.email})\n` +
      `Product: ${order.productName}\nQuantity: ${order.quantity}\nTotal: KES ${money(order.totalPrice)}\n` +
      `Delivery phone: ${order.deliveryPhone || '-'}\nDelivery address: ${order.deliveryAddress || '-'}\n` +
      `Notes: ${order.notes || '-'}\n\nThe receipt is attached.\n\nLog in to the admin panel to process it.`,
    attachments,
  });
  if (u?.email) {
    await sendEmail({
      subject: `Your ${name} receipt - ${ref}`,
      to: u.email,
      text:
        `Hi ${u.username},\n\nThank you for your order with ${name}!\n\nOrder: ${ref}\nProduct: ${order.productName}\n` +
        `Quantity: ${order.quantity}\nTotal: KES ${money(order.totalPrice)}\n\n` +
        `Your official receipt is attached to this email (PDF).\nWe will contact you shortly to arrange delivery and payment.\n\n${name}`,
      attachments,
    });
  }
}

/** Farmers submit for review; admins publish immediately. */
export async function submitProduct(req: Request, res: Response) {
  const admin = hasPermission(req.user, 'products.manage');
  const body = v.productFormSchema.parse(req.body);
  const product = new Product({ farmer: req.user!._id, status: admin ? 'approved' : 'pending' });
  await applyProductForm(product, body, req.file, admin);
  product.num = await nextNum('product');
  await product.save();
  clearSitemapCache();
  res.status(201).json({
    product: { id: product.num, status: product.status },
    message: admin ? 'Product published.' : 'Product submitted for review. We will approve it shortly.',
  });
}

// ------------------------------------------------------------- notifications
export async function notificationSummary(req: Request, res: Response) {
  const uid = req.user!._id;
  const [unread, recent] = await Promise.all([
    Notification.countDocuments({ user: uid, read: false }),
    Notification.find({ user: uid }).sort({ createdAt: -1 }).limit(5).lean(),
  ]);
  res.set('Cache-Control', 'private, no-store');
  res.json({ unread, recent: recent.map(notificationOut) });
}

export async function listNotifications(req: Request, res: Response) {
  const items = await Notification.find({ user: req.user!._id }).sort({ createdAt: -1 }).limit(300).lean();
  res.set('Cache-Control', 'private, no-store');
  res.json({ notifications: items.map(notificationOut) });
}

const ownNotification = (req: Request) => {
  if (!isValidObjectId(req.params.id)) throw notFound();
  // Scoped to the signed-in user: someone else's id simply is not found.
  return { _id: req.params.id, user: req.user!._id };
};

export async function markNotificationRead(req: Request, res: Response) {
  const r = await Notification.updateOne(ownNotification(req), { $set: { read: true } });
  if (!r.matchedCount) throw notFound();
  res.json({ message: 'Notification marked as read.' });
}

export async function markAllNotificationsRead(req: Request, res: Response) {
  await Notification.updateMany({ user: req.user!._id, read: false }, { $set: { read: true } });
  res.json({ message: 'All notifications marked as read.' });
}

export async function deleteNotification(req: Request, res: Response) {
  const r = await Notification.deleteOne(ownNotification(req));
  if (!r.deletedCount) throw notFound();
  res.json({ message: 'Notification deleted.' });
}

// ------------------------------------------------------------------- issues
export async function reportIssue(req: Request, res: Response) {
  const body = v.reportIssueSchema.parse(req.body);
  const report = await ErrorReport.findOne({ reference: String(req.params.reference).slice(0, 30) });
  if (report) {
    report.userNote = body.note || '';
    if (!report.user && req.user) report.user = req.user._id;
    await report.save();
    return res.json({ message: 'Thank you - our team has been notified and will look into it.' });
  }
  res.json({ message: 'Thank you for your feedback.' });
}

/** Crashes inside the React app, so they reach the Error Console too. */
export async function clientError(req: Request, res: Response) {
  const body = v.clientErrorSchema.parse(req.body);
  const reference = await logErrorReport({
    path: body.path,
    method: 'CLIENT',
    errorType: 'ClientError',
    detail: `${body.message}\n\n${body.stack || ''}`.slice(0, 8000),
    user: req.user?._id ?? null,
    source: 'client',
  });
  res.status(201).json({ reference });
}
