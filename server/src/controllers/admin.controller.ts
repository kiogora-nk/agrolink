import type { Request, Response } from 'express';
import { isValidObjectId } from 'mongoose';
import { publicBaseUrl } from '../config/env.js';
import {
  BlogPost,
  ContactMessage,
  ErrorReport,
  Notification,
  PasswordResetRequest,
  Review,
  TrainingSession,
} from '../models/misc.js';
import { Order, ORDER_STATUSES } from '../models/Order.js';
import { Product, PRODUCT_CATEGORIES } from '../models/Product.js';
import { Sale } from '../models/Sale.js';
import { User, isChief } from '../models/User.js';
import { company } from '../services/company.js';
import { CONTENT_FIELDS, contentMap, setContent } from '../services/content.js';
import { nextNum } from '../services/counters.js';
import { sendEmail, sendEmailInBackground } from '../services/email.js';
import { saveUploadedImage } from '../services/images.js';
import { notifyUser } from '../services/notify.js';
import { clearSitemapCache } from '../services/seo.js';
import { ensureStarterReviews } from '../services/starterReviews.js';
import { signReset } from '../services/tokens.js';
import { badRequest, intParam, notFound } from '../utils/http.js';
import { whatsappLink } from '../utils/links.js';
import { blogCard, orderOut, productCard } from '../utils/serialize.js';
import { containsRegex, escapeRegex, slugBase } from '../utils/text.js';
import * as v from '../validators/index.js';
import { applyProductForm } from './productForm.js';

const objectId = (id: unknown) => {
  if (!isValidObjectId(id)) throw notFound();
  return String(id);
};

// ---------------------------------------------------------------- dashboard
export async function dashboard(_req: Request, res: Response) {
  const [
    products, pending, approved, orders, users, unreadMessages, totalMessages, pendingTraining, trainingTotal,
    reviews, posts, openErrors, resetRequests, orderCounts, trainingCounts, messages, recentOrders, recentTraining, recentUsers,
  ] = await Promise.all([
    Product.estimatedDocumentCount(),
    Product.countDocuments({ status: 'pending' }),
    Product.countDocuments({ status: 'approved' }),
    Order.estimatedDocumentCount(),
    User.countDocuments({ system: { $ne: true } }),
    ContactMessage.countDocuments({ read: false }),
    ContactMessage.estimatedDocumentCount(),
    TrainingSession.countDocuments({ status: 'pending' }),
    TrainingSession.estimatedDocumentCount(),
    Review.estimatedDocumentCount(),
    BlogPost.estimatedDocumentCount(),
    ErrorReport.countDocuments({ status: 'open' }),
    PasswordResetRequest.countDocuments({ status: 'open' }),
    Order.aggregate<{ _id: string; n: number }>([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
    TrainingSession.aggregate<{ _id: string; n: number }>([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
    ContactMessage.find({}, 'name subject read createdAt').sort({ createdAt: -1 }).limit(10).lean(),
    // Pending first, then the most recent of the rest.
    Order.aggregate([
      { $addFields: { _p: { $cond: [{ $eq: ['$status', 'pending'] }, 0, 1] } } },
      { $sort: { _p: 1, createdAt: -1 } },
      { $limit: 10 },
      { $lookup: { from: 'users', localField: 'user', foreignField: '_id', as: 'user', pipeline: [{ $project: { username: 1, email: 1, phone: 1, location: 1 } }] } },
      { $unwind: { path: '$user', preserveNullAndEmptyArrays: true } },
    ]),
    TrainingSession.find({ status: { $in: ['pending', 'confirmed'] } }).sort({ createdAt: -1 }).limit(10).lean(),
    User.find({ system: { $ne: true } }, 'username email role createdAt verified').sort({ createdAt: -1 }).limit(10).lean(),
  ]);
  const toMap = (rows: { _id: string; n: number }[]) => Object.fromEntries(rows.map((r) => [r._id, r.n]));
  res.json({
    stats: {
      products, pendingProducts: pending, approvedProducts: approved, orders, users, messages: unreadMessages,
      totalMessages, training: pendingTraining, trainingSessions: trainingTotal, reviews, posts, openErrors, resetRequests,
    },
    orderCounts: toMap(orderCounts),
    trainingCounts: toMap(trainingCounts),
    messages: messages.map((m) => ({ id: String(m._id), name: m.name, subject: m.subject || 'General Inquiry', read: m.read, createdAt: m.createdAt })),
    recentOrders: recentOrders.map(orderOut),
    recentTraining: recentTraining.map(trainingOut),
    recentUsers: recentUsers.map((u) => ({ id: String(u._id), username: u.username, email: u.email, role: u.role, verified: u.verified, createdAt: u.createdAt })),
  });
}

// ----------------------------------------------------------------- messages
const messageOut = (m: Record<string, any>) => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
  id: String(m._id),
  name: m.name,
  email: m.email,
  phone: m.phone || '',
  subject: m.subject || '',
  message: m.message,
  read: Boolean(m.read),
  replied: Boolean(m.replied),
  replyMessage: m.replyMessage || '',
  repliedAt: m.repliedAt || null,
  createdAt: m.createdAt,
});

export async function listMessages(_req: Request, res: Response) {
  const messages = await ContactMessage.find().sort({ createdAt: -1 }).limit(500).lean();
  res.json({ messages: messages.map(messageOut) });
}

export async function getMessage(req: Request, res: Response) {
  const m = await ContactMessage.findById(objectId(req.params.id)).lean();
  if (!m) throw notFound('Message not found.');
  res.json({ message: messageOut(m) });
}

export async function replyMessage(req: Request, res: Response) {
  const { reply } = v.replySchema.parse(req.body);
  const m = await ContactMessage.findById(objectId(req.params.id));
  if (!m) throw notFound('Message not found.');
  m.replyMessage = reply;
  m.replied = true;
  m.read = true;
  m.repliedAt = new Date();
  await m.save();
  const name = company().name;
  const sent = await sendEmail({
    subject: `Re: ${m.subject || `Your message to ${name}`}`,
    to: m.email,
    text: `Hi ${m.name || 'there'},\n\nYou wrote to ${name}:\n"${m.message}"\n\nOur reply:\n${reply}\n\nThank you for reaching out.\n${name}`,
  });
  if (m.user) await notifyUser(m.user, 'Reply to your message', `An admin replied to "${m.subject || 'General Inquiry'}": ${reply.slice(0, 200)}`, 'message');
  res.json({ message: sent ? 'Reply sent successfully!' : 'Reply saved. The email could not be delivered (email is not configured or failed).', emailed: sent });
}

export async function markMessageRead(req: Request, res: Response) {
  const r = await ContactMessage.updateOne({ _id: objectId(req.params.id) }, { $set: { read: true } });
  if (!r.matchedCount) throw notFound('Message not found.');
  res.json({ message: 'Message marked as read.' });
}

export async function deleteMessage(req: Request, res: Response) {
  const m = await ContactMessage.findByIdAndDelete(objectId(req.params.id)).lean();
  if (!m) throw notFound('Message not found.');
  res.json({ message: `Message from ${m.name || 'Unknown sender'} deleted.` });
}

// ----------------------------------------------------------------- products
export async function listProducts(_req: Request, res: Response) {
  const products = await Product.find().sort({ createdAt: -1 }).limit(1000).populate('farmer', 'username verified').lean();
  res.json({ products: products.map(productCard), categories: PRODUCT_CATEGORIES });
}

export async function getProduct(req: Request, res: Response) {
  const p = await Product.findOne({ num: intParam(req.params.id) }).lean();
  if (!p) throw notFound('Product not found.');
  res.json({ product: productCard(p), categories: PRODUCT_CATEGORIES });
}

export async function createProduct(req: Request, res: Response) {
  const body = v.productFormSchema.parse(req.body);
  const product = new Product({ farmer: req.user!._id, status: 'approved' });
  await applyProductForm(product, body, req.file, true);
  product.num = await nextNum('product');
  await product.save();
  if (product.status === 'approved') await ensureStarterReviews(product);
  clearSitemapCache();
  res.status(201).json({ product: { id: product.num }, message: `Product "${product.name}" created.` });
}

export async function updateProduct(req: Request, res: Response) {
  const body = v.productFormSchema.parse(req.body);
  const product = await Product.findOne({ num: intParam(req.params.id) });
  if (!product) throw notFound('Product not found.');
  await applyProductForm(product, body, req.file, true);
  await product.save();
  if (product.status === 'approved') await ensureStarterReviews(product);
  clearSitemapCache();
  res.json({ message: `Product "${product.name}" updated.` });
}

export function setProductStatus(status: 'approved' | 'rejected') {
  return async (req: Request, res: Response) => {
    const product = await Product.findOneAndUpdate({ num: intParam(req.params.id) }, { $set: { status } }, { returnDocument: 'after' }).lean();
    if (!product) throw notFound('Product not found.');
    if (status === 'approved') await ensureStarterReviews(product);
    clearSitemapCache();
    res.json({ message: status === 'approved' ? `Product "${product.name}" approved!` : `Product "${product.name}" rejected.` });
  };
}

export async function deleteProduct(req: Request, res: Response) {
  const product = await Product.findOne({ num: intParam(req.params.id) }, '_id name').lean();
  if (!product) throw notFound('Product not found.');
  // Orders and sales keep their own name/price snapshot, so history survives.
  const [orders, sales] = await Promise.all([Order.exists({ product: product._id }), Sale.exists({ 'items.product': product._id })]);
  await Promise.all([Product.deleteOne({ _id: product._id }), Review.deleteMany({ product: product._id })]);
  clearSitemapCache();
  res.json({
    message: orders || sales ? 'Product deleted. Its past orders and sales keep their receipts.' : 'Product deleted.',
  });
}

// ------------------------------------------------------------------- orders
const ORDERS_PER_PAGE = 50;

export async function listOrders(req: Request, res: Response) {
  const q = v.adminOrdersQuery.parse(req.query);
  const filter: Record<string, unknown> = {};
  if (q.status !== 'all') filter.status = q.status;
  if (q.q) {
    const rx = containsRegex(q.q);
    const users = await User.find({ $or: [{ username: rx }, { email: rx }, { phone: rx }] }, '_id').limit(200).lean();
    const or: Record<string, unknown>[] = [
      { receiptNumber: rx }, { orderNumber: rx }, { deliveryPhone: rx }, { deliveryAddress: rx }, { productName: rx },
    ];
    if (users.length) or.push({ user: { $in: users.map((u) => u._id) } });
    if (/^\d+$/.test(q.q)) or.push({ num: Number(q.q) });
    filter.$or = or;
  }
  const [orders, total, grouped] = await Promise.all([
    Order.find(filter).sort({ createdAt: -1 }).skip((q.page - 1) * ORDERS_PER_PAGE).limit(ORDERS_PER_PAGE)
      .populate('user', 'username email phone location').lean(),
    Order.countDocuments(filter),
    Order.aggregate<{ _id: string; n: number }>([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
  ]);
  const counts: Record<string, number> = { all: grouped.reduce((a, g) => a + g.n, 0) };
  for (const s of ORDER_STATUSES) counts[s] = grouped.find((g) => g._id === s)?.n ?? 0;
  res.json({ orders: orders.map(orderOut), counts, page: q.page, pages: Math.max(1, Math.ceil(total / ORDERS_PER_PAGE)), total });
}

export async function updateOrderStatus(req: Request, res: Response) {
  const { status } = v.orderStatusSchema.parse(req.body);
  const order = await Order.findOne({ num: intParam(req.params.id) }).populate('user', 'username email');
  if (!order) throw notFound('Order not found.');
  order.status = status;
  if (status === 'delivered') order.deliveredAt = new Date();
  await order.save();
  const ref = order.receiptNumber || String(order.num);
  const user = order.user as unknown as { _id: string; username: string; email: string } | null;
  if (user) {
    await notifyUser(user._id, 'Order update', `Your order ${ref} is now "${status}".`, 'order');
    if (user.email) {
      sendEmailInBackground({
        subject: `Order ${ref} - ${status}`,
        to: user.email,
        text: `Hi ${user.username},\n\nYour order ${ref} for ${order.productName} is now: ${status}.\n\n${company().name}`,
      });
    }
  }
  res.json({ message: `Order marked "${status}".` });
}

// -------------------------------------------------------------------- users
export async function listUsers(_req: Request, res: Response) {
  const users = await User.find({}, 'username email phone role verified isActive batchNumber createdAt system location')
    .sort({ createdAt: -1 }).limit(2000).lean();
  res.json({
    users: users.map((u) => ({
      id: String(u._id), username: u.username, email: u.email, phone: u.phone || '', role: u.role, verified: Boolean(u.verified),
      isActive: u.isActive !== false, batchNumber: u.batchNumber || '', createdAt: u.createdAt, system: Boolean(u.system),
      location: u.location || '',
    })),
  });
}

export async function getUser(req: Request, res: Response) {
  const u = await User.findById(objectId(req.params.id), 'username email phone role').lean();
  if (!u) throw notFound('User not found.');
  res.json({ user: { id: String(u._id), username: u.username, email: u.email, phone: u.phone || '', role: u.role } });
}

export async function messageUser(req: Request, res: Response) {
  const body = v.userMessageSchema.parse(req.body);
  const user = await User.findById(objectId(req.params.id), 'username email phone').lean();
  if (!user) throw notFound('User not found.');
  await notifyUser(user._id, body.subject, body.message, 'message');
  let emailed = false;
  if (body.sendEmail && user.email) {
    emailed = await sendEmail({ subject: body.subject, to: user.email, text: `${body.message}\n\n${company().name}` });
  }
  const whatsapp = body.sendWhatsapp && user.phone ? whatsappLink(user.phone, body.message) : '';
  res.json({
    message: `Message sent to ${user.username}${emailed ? ' (email delivered)' : ''}.`,
    whatsapp,
    emailed,
  });
}

export async function toggleSuspend(req: Request, res: Response) {
  const user = await User.findById(objectId(req.params.id));
  if (!user) throw notFound('User not found.');
  if (isChief(user.role)) throw badRequest('You cannot suspend a chief admin.');
  if (String(user._id) === String(req.user!._id)) throw badRequest('You cannot suspend yourself.');
  user.isActive = !user.isActive;
  user.tokenVersion = (user.tokenVersion ?? 0) + 1; // sign them out everywhere
  await user.save();
  res.json({ message: `User ${user.isActive ? 'unsuspended' : 'suspended'}.`, isActive: user.isActive });
}

export async function broadcastTargets(_req: Request, res: Response) {
  const users = await User.find({ system: { $ne: true } }, 'username role').sort({ username: 1 }).limit(5000).lean();
  res.json({ users: users.map((u) => ({ id: String(u._id), username: u.username, role: u.role })) });
}

export async function broadcast(req: Request, res: Response) {
  const body = v.broadcastSchema.parse(req.body);
  const filter = body.userId ? { _id: objectId(body.userId) } : { isActive: true, system: { $ne: true } };
  const targets = await User.find(filter, '_id').lean();
  if (targets.length) {
    await Notification.insertMany(targets.map((u) => ({ user: u._id, title: body.title, message: body.message, type: 'broadcast' })));
  }
  res.json({ message: `Notification sent to ${targets.length} user(s).` });
}

// ----------------------------------------------------------- reset requests
export async function listResetRequests(req: Request, res: Response) {
  const status = req.query.status === 'handled' ? 'handled' : 'open';
  const [rows, open, handled] = await Promise.all([
    PasswordResetRequest.find({ status }).sort({ createdAt: -1 }).limit(200)
      .populate('user', 'username email phone').populate('handledBy', 'username').lean(),
    PasswordResetRequest.countDocuments({ status: 'open' }),
    PasswordResetRequest.countDocuments({ status: 'handled' }),
  ]);
  res.json({
    counts: { open, handled },
    requests: rows.map((r) => {
      const u = r.user as unknown as { _id: string; username: string; email: string; phone?: string } | null;
      return {
        id: String(r._id), status: r.status, identifier: r.identifier || '', contactPhone: r.contactPhone || u?.phone || '',
        createdAt: r.createdAt, handledAt: r.handledAt || null,
        handledBy: (r.handledBy as unknown as { username?: string } | null)?.username || '',
        user: u ? { id: String(u._id), username: u.username, email: u.email } : null,
        whatsapp: whatsappLink(r.contactPhone || u?.phone),
      };
    }),
  });
}

export async function generateResetLink(req: Request, res: Response) {
  const r = await PasswordResetRequest.findById(objectId(req.params.id)).populate('user', 'username phone passwordHash');
  if (!r) throw notFound('Request not found.');
  const u = r.user as unknown as { _id: string; username: string; phone?: string; passwordHash?: string } | null;
  if (!u) throw badRequest('No matching account was found for this request. Please contact the user to verify their details.');
  const link = `${publicBaseUrl()}/reset-password/${signReset(String(u._id), u.passwordHash)}`;
  r.status = 'handled';
  r.handledAt = new Date();
  r.handledBy = req.user!._id;
  await r.save();
  const whatsapp = whatsappLink(
    r.contactPhone || u.phone,
    `Hi ${u.username}, here is your ${company().name} password reset link (valid 1 hour): ${link}`,
  );
  res.json({ message: `Reset link generated for ${u.username}. Share it securely.`, link, whatsapp });
}

// ------------------------------------------------------------------- errors
export async function listErrors(req: Request, res: Response) {
  const status = req.query.status === 'resolved' ? 'resolved' : 'open';
  const [rows, open, resolved] = await Promise.all([
    ErrorReport.find({ status }).sort({ createdAt: -1 }).limit(200).populate('user', 'username').populate('resolvedBy', 'username').lean(),
    ErrorReport.countDocuments({ status: 'open' }),
    ErrorReport.countDocuments({ status: 'resolved' }),
  ]);
  res.json({
    counts: { open, resolved },
    reports: rows.map((r) => ({
      id: String(r._id), reference: r.reference, path: r.path, method: r.method, errorType: r.errorType, detail: r.detail || '',
      source: r.source, userNote: r.userNote || '', status: r.status, createdAt: r.createdAt, resolvedAt: r.resolvedAt || null,
      user: (r.user as unknown as { username?: string } | null)?.username || '',
      resolvedBy: (r.resolvedBy as unknown as { username?: string } | null)?.username || '',
    })),
  });
}

export async function resolveError(req: Request, res: Response) {
  const r = await ErrorReport.findById(objectId(req.params.id));
  if (!r) throw notFound('Report not found.');
  r.status = 'resolved';
  r.resolvedAt = new Date();
  r.resolvedBy = req.user!._id;
  await r.save();
  if (r.user) {
    await notifyUser(r.user, 'Issue resolved', `The problem you hit (ref ${r.reference}) has been resolved. Please try again - thank you for your patience.`, 'resolved');
  }
  res.json({ message: `Error ${r.reference} marked resolved.` });
}

/**
 * Clear the backlog in one go (e.g. reports left over from the old site).
 * Each person who reported one of them gets ONE "resolved" notice, not one
 * per report, and the matching "New error to resolve" admin alerts are read.
 */
export async function resolveAllErrors(req: Request, res: Response) {
  const open = await ErrorReport.find({ status: 'open' }, 'user').lean();
  if (!open.length) return res.json({ resolved: 0, notified: 0, message: 'There are no open error reports.' });
  const now = new Date();
  const r = await ErrorReport.updateMany(
    { _id: { $in: open.map((o) => o._id) }, status: 'open' },
    { $set: { status: 'resolved', resolvedAt: now, resolvedBy: req.user!._id } },
  );
  const reporters = [...new Set(open.map((o) => (o.user ? String(o.user) : '')).filter(Boolean))];
  for (const u of reporters) {
    await notifyUser(u, 'Issues resolved', 'The problems you reported have been fixed. Please try again - thank you for your patience.', 'resolved');
  }
  await Notification.updateMany({ type: 'error', read: false }, { $set: { read: true } });
  res.json({ resolved: r.modifiedCount, notified: reporters.length, message: `${r.modifiedCount} error report${r.modifiedCount === 1 ? '' : 's'} marked resolved; ${reporters.length} reporter${reporters.length === 1 ? '' : 's'} notified.` });
}

// ----------------------------------------------------------------- training
function trainingOut(t: Record<string, any>) { // eslint-disable-line @typescript-eslint/no-explicit-any
  return {
    id: String(t._id), name: t.name, email: t.email, phone: t.phone, sessionType: t.sessionType || '',
    preferredDate: t.preferredDate || null, preferredTime: t.preferredTime || '', message: t.message || '',
    status: t.status, createdAt: t.createdAt,
  };
}

export async function listTraining(_req: Request, res: Response) {
  const rows = await TrainingSession.find().sort({ createdAt: -1 }).limit(500).lean();
  res.json({ sessions: rows.map(trainingOut) });
}

export async function updateTraining(req: Request, res: Response) {
  const { status } = v.trainingStatusSchema.parse(req.body);
  const r = await TrainingSession.updateOne({ _id: objectId(req.params.id) }, { $set: { status } });
  if (!r.matchedCount) throw notFound('Training request not found.');
  res.json({ message: 'Training status updated.' });
}

// ---------------------------------------------------------------------- CMS
export async function getCms(_req: Request, res: Response) {
  const map = await contentMap();
  res.json({ fields: CONTENT_FIELDS, values: Object.fromEntries(CONTENT_FIELDS.map((f) => [f.key, map[f.key] ?? ''])) });
}

export async function saveCms(req: Request, res: Response) {
  const files = (req.files as Express.Multer.File[] | undefined) || [];
  const errors: string[] = [];
  for (const field of CONTENT_FIELDS) {
    if (field.kind === 'image') {
      const file = files.find((f) => f.fieldname === field.key);
      if (file) {
        try {
          const saved = await saveUploadedImage(file);
          if (saved) await setContent(field.key, saved.ref);
        } catch (err) {
          errors.push(`${field.label}: ${(err as Error).message}`);
        }
      } else if (req.body[`${field.key}__remove`] === '1') {
        await setContent(field.key, '');
      }
      continue;
    }
    const value = req.body[field.key];
    if (typeof value === 'string') await setContent(field.key, value.trim().slice(0, 5000));
  }
  if (errors.length) throw badRequest(errors.join(' '));
  res.json({ message: 'Site content updated.' });
}

// --------------------------------------------------------------------- blog
async function uniqueSlug(title: string, exceptId?: unknown) {
  const base = slugBase(title).slice(0, 200);
  const taken = new Set(
    (await BlogPost.find({ slug: new RegExp(`^${escapeRegex(base)}(-\\d+)?$`), ...(exceptId ? { _id: { $ne: exceptId } } : {}) }, 'slug').lean())
      .map((p) => p.slug),
  );
  if (!taken.has(base)) return base;
  let i = 2;
  while (taken.has(`${base}-${i}`)) i++;
  return `${base}-${i}`;
}

export async function listPosts(_req: Request, res: Response) {
  const posts = await BlogPost.find({}, 'num title slug published image createdAt updatedAt').sort({ createdAt: -1 }).limit(500).lean();
  res.json({ posts: posts.map((p) => blogCard(p, 0)) });
}

export async function getPost(req: Request, res: Response) {
  const p = await BlogPost.findOne({ num: intParam(req.params.id) }).lean();
  if (!p) throw notFound('Post not found.');
  res.json({ post: { ...blogCard(p, 0), body: p.body || '' } });
}

async function applyPost(post: InstanceType<typeof BlogPost>, req: Request) {
  const body = v.blogSchema.parse(req.body);
  post.title = body.title;
  post.body = body.body;
  post.published = body.published;
  const saved = await saveUploadedImage(req.file);
  if (saved) post.image = saved.ref;
  else if (body.imageUrl) post.image = /^https?:\/\//.test(body.imageUrl) ? body.imageUrl : `https://${body.imageUrl}`;
}

export async function createPost(req: Request, res: Response) {
  const post = new BlogPost({ author: req.user!._id });
  await applyPost(post, req);
  post.slug = await uniqueSlug(post.title);
  post.num = await nextNum('blog');
  await post.save();
  clearSitemapCache();
  res.status(201).json({ post: { id: post.num, slug: post.slug }, message: 'Post created.' });
}

export async function updatePost(req: Request, res: Response) {
  const post = await BlogPost.findOne({ num: intParam(req.params.id) });
  if (!post) throw notFound('Post not found.');
  await applyPost(post, req);
  await post.save();
  clearSitemapCache();
  res.json({ post: { id: post.num, slug: post.slug }, message: 'Post updated.' });
}

export async function deletePost(req: Request, res: Response) {
  const r = await BlogPost.deleteOne({ num: intParam(req.params.id) });
  if (!r.deletedCount) throw notFound('Post not found.');
  clearSitemapCache();
  res.json({ message: 'Post deleted.' });
}
