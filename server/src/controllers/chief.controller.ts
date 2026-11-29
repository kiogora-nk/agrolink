import type { Request, Response } from 'express';
import { isValidObjectId } from 'mongoose';
import { env, publicBaseUrl } from '../config/env.js';
import { logger } from '../config/logger.js';
import { BlogPost, ContactMessage, JobRun, Review, TrainingSession } from '../models/misc.js';
import { Order } from '../models/Order.js';
import { Product } from '../models/Product.js';
import { User, isChief } from '../models/User.js';
import { company } from '../services/company.js';
import { activeProvider, senderAddress, sendEmail } from '../services/email.js';
import { notifyUser } from '../services/notify.js';
import { hashPassword } from '../services/password.js';
import { customerMonthlyPdf, systemMonthlyCsv, systemMonthlyPdf, type MonthlyStats, type OrderLike } from '../services/pdf.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/http.js';
import { escapeRegex, money } from '../utils/text.js';
import * as v from '../validators/index.js';

const findUser = async (id: unknown) => {
  if (!isValidObjectId(id)) throw notFound();
  const u = await User.findById(id);
  if (!u) throw notFound('User not found.');
  return u;
};

export async function dashboard(_req: Request, res: Response) {
  const [products, pending, orders, revenueAgg, users, admins, farmers, messages, training, posts, reviews, recentOrders, recentUsers] =
    await Promise.all([
      Product.estimatedDocumentCount(),
      Product.countDocuments({ status: 'pending' }),
      Order.estimatedDocumentCount(),
      Order.aggregate<{ total: number }>([{ $group: { _id: null, total: { $sum: '$totalPrice' } } }]),
      User.countDocuments({ system: { $ne: true } }),
      User.countDocuments({ role: { $in: ['admin', 'chief_admin'] } }),
      User.countDocuments({ role: 'farmer' }),
      ContactMessage.countDocuments({ read: false }),
      TrainingSession.countDocuments({ status: 'pending' }),
      BlogPost.estimatedDocumentCount(),
      Review.estimatedDocumentCount(),
      Order.find({}, 'num receiptNumber productName totalPrice status createdAt').sort({ createdAt: -1 }).limit(8).lean(),
      User.find({ system: { $ne: true } }, 'username role createdAt').sort({ createdAt: -1 }).limit(8).lean(),
    ]);
  res.json({
    stats: { products, pendingProducts: pending, orders, revenue: revenueAgg[0]?.total || 0, users, admins, farmers, messages, training, posts, reviews },
    recentOrders: recentOrders.map((o) => ({ id: o.num, receiptNumber: o.receiptNumber, productName: o.productName, totalPrice: o.totalPrice, status: o.status, createdAt: o.createdAt })),
    recentUsers: recentUsers.map((u) => ({ id: String(u._id), username: u.username, role: u.role, createdAt: u.createdAt })),
  });
}

export async function setRole(req: Request, res: Response) {
  const { role } = v.roleSchema.parse(req.body);
  const user = await findUser(req.params.id);
  if (String(user._id) === String(req.user!._id) && role !== 'chief_admin') {
    throw badRequest('You cannot remove your own chief admin role.');
  }
  user.role = role;
  // Batch numbers belong to chief admins only.
  if (role !== 'chief_admin') user.batchNumber = undefined;
  user.tokenVersion = (user.tokenVersion ?? 0) + 1;
  await user.save();
  res.json({ message: `${user.username} is now ${role}.` });
}

export async function toggleVerified(req: Request, res: Response) {
  const user = await findUser(req.params.id);
  user.verified = !user.verified;
  await user.save();
  if (user.verified) {
    const name = company().name;
    await notifyUser(user._id, 'You are now a verified member', 'A chief admin has verified your account. A verified badge now appears on your profile and listings.', 'verification');
    void sendEmail({
      subject: `You are now verified on ${name}`,
      to: user.email,
      text: `Hi ${user.username},\n\nYour account has been verified on ${name}. A verified badge now appears across the site on your profile and listings.\n\nThank you for being a trusted member of our community.`,
    });
  }
  res.json({ message: `${user.username} is now ${user.verified ? 'verified' : 'unverified'}.`, verified: user.verified });
}

export async function setBatchNumber(req: Request, res: Response) {
  const { batchNumber } = v.batchSchema.parse(req.body);
  const user = await findUser(req.params.id);
  if (String(user._id) === String(req.user!._id) && !batchNumber) throw badRequest('You cannot remove your own batch number.');
  if (batchNumber) {
    const holder = await User.findOne({ batchNumber: new RegExp(`^${escapeRegex(batchNumber)}$`, 'i'), _id: { $ne: user._id } }, 'username').lean();
    if (holder) throw conflict(`Batch number ${batchNumber} is already held by ${holder.username}.`);
    if (!isChief(user.role)) throw badRequest('Batch numbers are only granted to chief admins.');
  }
  user.batchNumber = batchNumber || undefined;
  try {
    await user.save();
  } catch (err) {
    if ((err as { code?: number }).code === 11000) throw conflict(`Batch number ${batchNumber} is already taken.`);
    throw err;
  }
  if (batchNumber) {
    const name = company().name;
    await notifyUser(user._id, 'You have been granted a batch number', `Your official batch number is ${batchNumber}. It now appears on your profile as your ${name} identity.`, 'verification');
    void sendEmail({
      subject: `Your batch number on ${name}`,
      to: user.email,
      text: `Hi ${user.username},\n\nYou have been granted the official batch number ${batchNumber} on ${name}. It now appears on your profile as your official identity.\n\nThank you for your service to our community.`,
    });
    return res.json({ message: `${user.username} was granted batch number ${batchNumber}.` });
  }
  res.json({ message: `Batch number removed from ${user.username}.` });
}

export async function createStaff(req: Request, res: Response) {
  const body = v.createStaffSchema.parse(req.body);
  const [byName, byEmail] = await Promise.all([
    User.exists({ username: new RegExp(`^${escapeRegex(body.username)}$`, 'i') }),
    User.exists({ email: body.email }),
  ]);
  if (byName) throw conflict('Username already exists.');
  if (byEmail) throw conflict('Email already exists.');
  await User.create({
    username: body.username,
    email: body.email,
    phone: body.phone,
    role: body.role,
    verified: true,
    passwordHash: await hashPassword(body.password),
  });
  const label = body.role.replace('_', ' ');
  const name = company().name;
  void sendEmail({
    subject: `You are now a ${label} on ${name}`,
    to: body.email,
    text: `Hi ${body.username},\n\nA ${label} account has been created for you on ${name}.\n\nUsername: ${body.username}\nSign in at ${publicBaseUrl()}/login\n\nPlease change your password after your first login.`,
  });
  res.status(201).json({ message: `${label.replace(/\b\w/g, (c) => c.toUpperCase())} account "${body.username}" created.` });
}

export function emailStatus(_req: Request, res: Response) {
  const provider = activeProvider();
  res.json({
    provider,
    configured: provider !== 'log',
    sender: senderAddress(),
    smtpServer: provider === 'smtp' ? `${env.MAIL_SERVER}:${env.MAIL_PORT}` : '',
  });
}

export async function testEmail(req: Request, res: Response) {
  const { email } = v.testEmailSchema.parse(req.body);
  const provider = activeProvider();
  if (provider === 'log') {
    throw badRequest('Email is not configured: set BREVO_API_KEY (recommended on Render) or RESEND_API_KEY, or MAIL_USERNAME / MAIL_PASSWORD for SMTP.');
  }
  const sent = await sendEmail({
    subject: `Test email from ${company().name}`,
    to: email,
    text: `This is a test email sent from the chief admin panel.\n\nProvider: ${provider}\nFrom: ${senderAddress()}\n\nIf you received this, email delivery is working.`,
  });
  if (!sent) throw badRequest(`Email send failed - ${provider} refused it. Check the server logs for the exact error.`);
  res.json({ message: `Test email handed to ${provider} for ${email}. If it does not arrive, check the spam folder and the provider dashboard.` });
}

// ----------------------------------------------------------- monthly reports
export function previousMonthRange(now = new Date()) {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const label = start.toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const key = `${start.getUTCFullYear()}-${String(start.getUTCMonth() + 1).padStart(2, '0')}`;
  return { start, end, label, key };
}

async function monthData(start: Date, end: Date) {
  const orders = await Order.find({ createdAt: { $gte: start, $lt: end } })
    .sort({ createdAt: 1 })
    .populate('user', 'username email')
    .lean();
  const revenue = orders.reduce((a, o) => a + (o.totalPrice || 0), 0);
  const byProduct = new Map<string, number>();
  for (const o of orders) byProduct.set(o.productName || 'Product', (byProduct.get(o.productName || 'Product') || 0) + (o.totalPrice || 0));
  const top = [...byProduct.entries()].sort((a, b) => b[1] - a[1])[0];
  const stats: MonthlyStats = {
    orders: orders.length,
    revenue,
    delivered: orders.filter((o) => o.status === 'delivered').length,
    cancelled: orders.filter((o) => o.status === 'cancelled').length,
    newUsers: await User.countDocuments({ createdAt: { $gte: start, $lt: end }, system: { $ne: true } }),
    customersWithOrders: new Set(orders.map((o) => String((o.user as { _id?: unknown })?._id ?? o.user))).size,
    topProduct: top ? `${top[0]} (KES ${money(top[1])})` : null,
  };
  return { orders: orders as unknown as OrderLike[], stats };
}

/**
 * Email last month's statements (one per customer) and the system report to
 * the chief admin. Guarded by a JobRun row so the scheduled run, a manual
 * trigger and an external cron can never send the same month twice - unless
 * `force` is set from the admin panel.
 */
export async function sendMonthlyReports(force = false): Promise<string> {
  const { start, end, label, key } = previousMonthRange();
  const jobId = `monthly-reports:${key}`;
  if (!force) {
    try {
      await JobRun.create({ _id: jobId });
    } catch (err) {
      if ((err as { code?: number }).code === 11000) return `Monthly reports for ${label} were already sent.`;
      throw err;
    }
  }
  const { orders, stats } = await monthData(start, end);
  const name = company().name;
  const byUser = new Map<string, OrderLike[]>();
  for (const o of orders) {
    const u = o.user as { email?: string; username?: string } & { _id?: unknown };
    const id = String(u?._id ?? '');
    if (!id) continue;
    byUser.set(id, [...(byUser.get(id) || []), o]);
  }
  let mailed = 0;
  for (const list of byUser.values()) {
    const u = list[0].user as { username: string; email: string };
    if (!u?.email) continue;
    try {
      const total = list.reduce((a, o) => a + (o.totalPrice || 0), 0);
      const pdf = await customerMonthlyPdf(u, list, label);
      const ok = await sendEmail({
        subject: `Your ${name} statement - ${label}`,
        to: u.email,
        text: `Hi ${u.username},\n\nThank you for shopping with us in ${label}!\nYou placed ${list.length} order(s) totalling KES ${money(total)}.\n\nYour monthly statement is attached (PDF).\n\n${name}`,
        attachments: [{ filename: `statement_${label.replace(' ', '_').toLowerCase()}.pdf`, content: pdf, contentType: 'application/pdf' }],
      });
      if (ok) mailed++;
    } catch (err) {
      logger.error({ err: (err as Error).message }, 'Monthly statement failed');
    }
  }
  let systemSent = false;
  const to = env.CHIEF_ADMIN_EMAIL || company().email;
  try {
    const slug = label.replace(' ', '_').toLowerCase();
    systemSent = await sendEmail({
      subject: `${name} system report - ${label}`,
      to,
      text: `Monthly system report for ${label}.\n\nOrders: ${stats.orders}\nRevenue: KES ${money(stats.revenue)}\nNew users: ${stats.newUsers}\n\nThe full report is attached as PDF and spreadsheet (CSV).`,
      attachments: [
        { filename: `system_report_${slug}.pdf`, content: await systemMonthlyPdf(stats, orders, label), contentType: 'application/pdf' },
        { filename: `system_report_${slug}.csv`, content: systemMonthlyCsv(orders, stats, label), contentType: 'text/csv' },
      ],
    });
  } catch (err) {
    logger.error({ err: (err as Error).message }, 'System monthly report failed');
  }
  const summary =
    `Monthly reports for ${label}: ${stats.orders} order(s), KES ${money(stats.revenue)} revenue. ` +
    `${mailed} customer statement(s) emailed; system report to ${to}: ${systemSent ? 'sent' : 'not sent (email off or failed)'}.`;
  await JobRun.updateOne({ _id: jobId }, { $set: { summary, finishedAt: new Date() } }, { upsert: true });
  logger.info(summary);
  return summary;
}

export async function sendReportsNow(_req: Request, res: Response) {
  res.json({ message: await sendMonthlyReports(true) });
}

export async function previewReport(_req: Request, res: Response) {
  const { start, end, label } = previousMonthRange();
  const { orders, stats } = await monthData(start, end);
  const pdf = await systemMonthlyPdf(stats, orders, label);
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename="system_report_${label.replace(' ', '_').toLowerCase()}.pdf"`,
    'Cache-Control': 'private, no-store',
  });
  res.send(pdf);
}

/** For an external free scheduler (GitHub Actions / cron-job.org). */
export async function cronMonthlyReports(req: Request, res: Response) {
  if (!env.CRON_SECRET || req.get('x-cron-secret') !== env.CRON_SECRET) throw forbidden('Invalid cron secret.');
  res.json({ message: await sendMonthlyReports(false) });
}
