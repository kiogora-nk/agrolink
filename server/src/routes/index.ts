import { Router } from 'express';
import * as account from '../controllers/account.controller.js';
import * as admin from '../controllers/admin.controller.js';
import * as auth from '../controllers/auth.controller.js';
import * as chief from '../controllers/chief.controller.js';
import * as pos from '../controllers/pos.controller.js';
import * as pub from '../controllers/public.controller.js';
import * as sub from '../controllers/subscription.controller.js';
import { requireSubscription } from '../services/subscriptions.js';
import * as users from '../controllers/users.controller.js';
import { requireAuth, requireProductManager } from '../middleware/auth.js';
import { ADMIN_AREA, auditRequests, requireChiefAdmin, requirePermission as can } from '../services/rbac.js';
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
// Every route names the PERMISSION it needs (services/rbac.ts). Role names are
// never checked here; the chief admin simply holds every permission.
const a = Router();
a.use(requireAuth, auditRequests('admin'));
a.get('/dashboard', can(...ADMIN_AREA), admin.dashboard);
a.get('/messages', can('messages.manage'), admin.listMessages);
a.get('/messages/:id', can('messages.manage'), admin.getMessage);
a.post('/messages/:id/reply', can('messages.manage'), admin.replyMessage);
a.post('/messages/:id/read', can('messages.manage'), admin.markMessageRead);
a.delete('/messages/:id', can('messages.manage'), admin.deleteMessage);
a.get('/products', can('products.manage'), admin.listProducts);
a.post('/products', can('products.manage'), upload.single('image'), admin.createProduct);
a.get('/products/:id', can('products.manage'), admin.getProduct);
a.put('/products/:id', can('products.manage'), upload.single('image'), admin.updateProduct);
a.post('/products/:id/approve', can('products.manage'), admin.setProductStatus('approved'));
a.post('/products/:id/reject', can('products.manage'), admin.setProductStatus('rejected'));
a.delete('/products/:id', can('products.manage'), admin.deleteProduct);
a.get('/orders', can('orders.manage'), admin.listOrders);
a.post('/orders/:id/status', can('orders.manage'), admin.updateOrderStatus);
// User management (hierarchy rules are checked inside each handler too).
a.get('/users', can('users.read'), users.listUsers);
a.post('/users', can('users.create', 'admins.create'), users.createUser);
a.get('/users/:id', can('users.read'), users.getUser);
a.patch('/users/:id', can('users.update', 'admins.update'), users.updateUser);
a.post('/users/:id/role', can('users.manage_roles', 'admins.update'), users.changeRole);
a.post('/users/:id/status', can('users.suspend', 'admins.update'), users.setStatus);
a.post('/users/:id/suspend', can('users.suspend', 'admins.update'), users.toggleSuspend);
a.post('/users/:id/reset-password', can('users.reset_password'), users.sendResetLink);
a.delete('/users/:id', can('users.delete', 'admins.delete'), users.deleteUser);
a.post('/users/:id/message', can('notifications.send'), admin.messageUser);
a.get('/notify/targets', can('notifications.send'), admin.broadcastTargets);
a.post('/notify', can('notifications.send'), admin.broadcast);
a.get('/reset-requests', can('users.reset_password'), admin.listResetRequests);
a.post('/reset-requests/:id/link', can('users.reset_password'), admin.generateResetLink);
a.get('/errors', can('errors.manage'), admin.listErrors);
a.post('/errors/resolve-all', can('errors.manage'), admin.resolveAllErrors);
a.post('/errors/:id/resolve', can('errors.manage'), admin.resolveError);
a.get('/training', can('training.manage'), admin.listTraining);
a.post('/training/:id/status', can('training.manage'), admin.updateTraining);
a.get('/cms', can('content.manage'), admin.getCms);
a.put('/cms', can('content.manage'), upload.any(), admin.saveCms);
a.get('/blog', can('content.manage'), admin.listPosts);
a.post('/blog', can('content.manage'), upload.single('image'), admin.createPost);
a.get('/blog/:id', can('content.manage'), admin.getPost);
a.put('/blog/:id', can('content.manage'), upload.single('image'), admin.updatePost);
a.delete('/blog/:id', can('content.manage'), admin.deletePost);
a.get('/audit', can('audit_logs.read'), users.auditLogList);
api.use('/admin', a);

// ------------------------------------------------------------- chief admin
const c = Router();
c.use(requireAuth, auditRequests('chief'));
// Chief-only: system overview, the permission matrix, badges.
c.get('/dashboard', requireChiefAdmin, chief.dashboard);
c.get('/roles', requireChiefAdmin, users.getRoles);
c.put('/roles', requireChiefAdmin, users.saveRoles);
c.post('/users/:id/verify', requireChiefAdmin, chief.toggleVerified);
c.post('/users/:id/batch-number', requireChiefAdmin, chief.setBatchNumber);
// Older paths kept working, now permission-checked.
c.post('/users/:id/role', can('users.manage_roles', 'admins.update'), users.changeRole);
c.post('/staff', can('users.create', 'admins.create'), users.createUser);
c.get('/email-status', can('settings.manage'), chief.emailStatus);
c.post('/test-email', can('settings.manage'), chief.testEmail);
c.post('/reports/send', can('reports.read'), chief.sendReportsNow);
c.get('/reports/preview.pdf', can('reports.read'), chief.previewReport);
c.get('/subscriptions', can('subscriptions.manage'), sub.adminOverview);
c.put('/subscriptions/settings', can('subscriptions.manage'), sub.saveSettings);
c.post('/subscriptions/activate', can('subscriptions.manage'), sub.activate);
c.post('/subscriptions/deactivate', can('subscriptions.manage'), sub.deactivate);
c.get('/subscriptions/subscribers', can('subscriptions.manage', 'payments.read'), sub.subscribers);
c.get('/subscriptions/analytics', can('subscriptions.manage', 'payments.read', 'analytics.read'), sub.analytics);
c.get('/subscriptions/audit', can('subscriptions.manage', 'audit_logs.read'), sub.auditLog);
c.post('/subscriptions/manual-payment', can('payments.manage'), sub.recordManualPayment);
api.use('/chief', c);

api.post('/cron/monthly-reports', chief.cronMonthlyReports);

// ---------------------------------------------------------------------- POS
const p = Router();
p.use(requireAuth, auditRequests('pos'), can('pos.use', 'pos.manage'));
p.get('/catalogue', pos.catalogue);
p.post('/checkout', limit.posLimiter, pos.checkout);
p.get('/sales', pos.listSales);
p.get('/sales/:id', pos.getSale);
p.post('/sales/:id/payment', can('pos.manage'), pos.updatePayment);
p.post('/sales/:id/void', can('pos.manage'), pos.voidSale);
p.get('/summary', can('pos.manage'), pos.summary);
api.use('/pos', p);
