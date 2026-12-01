import { Router } from 'express';
import * as account from '../controllers/account.controller.js';
import * as admin from '../controllers/admin.controller.js';
import * as auth from '../controllers/auth.controller.js';
import * as chief from '../controllers/chief.controller.js';
import * as pos from '../controllers/pos.controller.js';
import * as pub from '../controllers/public.controller.js';
import * as sub from '../controllers/subscription.controller.js';
import { requireSubscription } from '../services/subscriptions.js';
import { requireAdmin, requireAuth, requireChief, requirePos, requirePosManager, requireProductManager } from '../middleware/auth.js';
import * as limit from '../middleware/security.js';
import { upload } from '../middleware/upload.js';
import { pingDb } from '../config/db.js';
import { headFor, renderHead } from '../services/seo.js';

export const api = Router();

// ------------------------------------------------------------------ health
api.get('/health', (_req, res) => {
  res.set('Cache-Control', 'no-store').json({ status: 'ok', uptime: Math.round(process.uptime()) });
});
api.get('/ready', async (_req, res) => {
  const db = await pingDb();
  res.set('Cache-Control', 'no-store').status(db ? 200 : 503).json({ status: db ? 'ready' : 'degraded', database: db ? 'up' : 'down' });
});

// ------------------------------------------------------------------ public
api.get('/config', pub.config);
api.get('/home', pub.home);
api.get('/products', pub.listProducts);
api.get('/products/:id', pub.productDetail);
api.get('/recommendations', pub.recommendations);
api.post('/products/:id/reviews', requireAuth, limit.formLimiter, pub.addReview);
api.get('/blog', pub.blogList);
api.get('/blog/:slug', pub.blogPost);
api.get('/users/:username', pub.publicProfile);
api.post('/training', limit.formLimiter, pub.bookTraining);
api.post('/contact', limit.formLimiter, pub.sendContact);
api.post('/disease-detection', limit.formLimiter, upload.single('image'), pub.diagnose);
api.get('/disease-detection/recent', pub.recentScans);
api.get('/climate', limit.climateLimiter, pub.climateForecast);
api.get('/seo/head', async (req, res) => {
  const path = String(req.query.path || '/').slice(0, 400);
  const search = String(req.query.search || '').slice(0, 400);
  const meta = await headFor(path, search);
  const config = await pub.configScript().catch(() => '');
  res.set('Cache-Control', 'public, max-age=300').json({ status: meta.status, head: renderHead(meta) + config });
});

// -------------------------------------------------------------------- auth
api.get('/auth/me', auth.me);
api.post('/auth/register', limit.registerLimiter, auth.register);
api.post('/auth/login', limit.loginLimiter, auth.login);
api.post('/auth/logout', auth.logout);
api.post('/auth/forgot-password', limit.resetLimiter, auth.forgotPassword);
api.get('/auth/reset-password/:token', auth.checkResetToken);
api.post('/auth/reset-password', limit.resetLimiter, auth.resetPassword);
api.post('/auth/admin-reset-request', limit.resetLimiter, auth.requestAdminReset);
api.post('/auth/change-password', requireAuth, limit.resetLimiter, auth.changePassword);

// ----------------------------------------------------------------- account
api.get('/dashboard', requireAuth, account.dashboard);
api.patch('/profile', requireAuth, upload.single('avatar'), account.updateProfile);
api.get('/orders/mine', requireAuth, account.myOrders);
api.post('/orders', requireAuth, limit.orderLimiter, requireSubscription('place orders'), account.placeOrder);
api.get('/orders/:id', requireAuth, account.orderReceipt);
api.get('/orders/:id/receipt.pdf', requireAuth, account.orderReceiptPdf);
api.post('/products', requireProductManager, requireSubscription('list products'), upload.single('image'), account.submitProduct);
api.get('/notifications', requireAuth, account.listNotifications);
api.get('/notifications/summary', requireAuth, account.notificationSummary);
api.post('/notifications/read-all', requireAuth, account.markAllNotificationsRead);
api.post('/notifications/:id/read', requireAuth, account.markNotificationRead);
api.delete('/notifications/:id', requireAuth, account.deleteNotification);
api.post('/report-issue/:reference', limit.formLimiter, account.reportIssue);
api.post('/client-errors', limit.clientErrorLimiter, account.clientError);

// ------------------------------------------------------------ subscriptions
// Never gated by requireSubscription: people must always be able to pay.
api.get('/subscription', requireAuth, sub.mySubscription);
api.post('/subscription/checkout', requireAuth, limit.formLimiter, sub.checkout);
api.get('/subscription/transactions/:id', requireAuth, sub.myTransaction);
// Safaricom's server calls this (token in the path, no cookie, no CSRF header).
api.post('/payments/mpesa/callback/:token', sub.mpesaCallback);

// ------------------------------------------------------------------- admin
const a = Router();
a.use(requireAdmin);
a.get('/dashboard', admin.dashboard);
a.get('/messages', admin.listMessages);
a.get('/messages/:id', admin.getMessage);
a.post('/messages/:id/reply', admin.replyMessage);
a.post('/messages/:id/read', admin.markMessageRead);
a.delete('/messages/:id', admin.deleteMessage);
a.get('/products', admin.listProducts);
a.post('/products', upload.single('image'), admin.createProduct);
a.get('/products/:id', admin.getProduct);
a.put('/products/:id', upload.single('image'), admin.updateProduct);
a.post('/products/:id/approve', admin.setProductStatus('approved'));
a.post('/products/:id/reject', admin.setProductStatus('rejected'));
a.delete('/products/:id', admin.deleteProduct);
a.get('/orders', admin.listOrders);
a.post('/orders/:id/status', admin.updateOrderStatus);
a.get('/users', admin.listUsers);
a.get('/users/:id', admin.getUser);
a.post('/users/:id/message', admin.messageUser);
a.post('/users/:id/suspend', admin.toggleSuspend);
a.get('/notify/targets', admin.broadcastTargets);
a.post('/notify', admin.broadcast);
a.get('/reset-requests', admin.listResetRequests);
a.post('/reset-requests/:id/link', admin.generateResetLink);
a.get('/errors', admin.listErrors);
a.post('/errors/resolve-all', admin.resolveAllErrors);
a.post('/errors/:id/resolve', admin.resolveError);
a.get('/training', admin.listTraining);
a.post('/training/:id/status', admin.updateTraining);
a.get('/cms', admin.getCms);
a.put('/cms', upload.any(), admin.saveCms);
a.get('/blog', admin.listPosts);
a.post('/blog', upload.single('image'), admin.createPost);
a.get('/blog/:id', admin.getPost);
a.put('/blog/:id', upload.single('image'), admin.updatePost);
a.delete('/blog/:id', admin.deletePost);
api.use('/admin', a);

// ------------------------------------------------------------- chief admin
const c = Router();
c.use(requireChief);
c.get('/dashboard', chief.dashboard);
c.post('/users/:id/role', chief.setRole);
c.post('/users/:id/verify', chief.toggleVerified);
c.post('/users/:id/batch-number', chief.setBatchNumber);
c.post('/staff', chief.createStaff);
c.get('/email-status', chief.emailStatus);
c.post('/test-email', chief.testEmail);
c.post('/reports/send', chief.sendReportsNow);
c.get('/subscriptions', sub.adminOverview);
c.put('/subscriptions/settings', sub.saveSettings);
c.post('/subscriptions/activate', sub.activate);
c.post('/subscriptions/deactivate', sub.deactivate);
c.get('/subscriptions/subscribers', sub.subscribers);
c.get('/subscriptions/analytics', sub.analytics);
c.get('/subscriptions/audit', sub.auditLog);
c.post('/subscriptions/manual-payment', sub.recordManualPayment);
c.get('/reports/preview.pdf', chief.previewReport);
api.use('/chief', c);

api.post('/cron/monthly-reports', chief.cronMonthlyReports);

// ---------------------------------------------------------------------- POS
const p = Router();
p.use(requirePos);
p.get('/catalogue', pos.catalogue);
p.post('/checkout', limit.posLimiter, pos.checkout);
p.get('/sales', pos.listSales);
p.get('/sales/:id', pos.getSale);
p.post('/sales/:id/payment', requirePosManager, pos.updatePayment);
p.post('/sales/:id/void', requirePosManager, pos.voidSale);
p.get('/summary', requirePosManager, pos.summary);
api.use('/pos', p);
