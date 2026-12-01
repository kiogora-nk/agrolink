import { lazy, type ComponentType, type ReactNode } from 'react';
import { createBrowserRouter, isRouteErrorResponse, Navigate, useRouteError } from 'react-router';
import { ErrorState } from '../components/ui';
import { MainLayout } from '../layouts/MainLayout';
import Home from '../pages/Home';
import { ApiError, api } from '../services/api';
import { canManagePos, canManageProducts, canPos, Guard, isAdmin, isChief, perm } from './guards';

/**
 * Lazy routes: the homepage ships in the main bundle; every other page is its
 * own chunk, fetched on first visit. After a deploy an old tab may ask for a
 * chunk that no longer exists - reload once to pick up the new build.
 */
const STALE_BUILD = /dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i;
export const isStaleBuildError = (err: unknown) => STALE_BUILD.test(String((err as Error)?.message || err));

/** Reload onto the new build, at most once per 30 seconds (a real outage cannot loop). */
export function reloadForNewBuild(): boolean {
  const last = Number(sessionStorage.getItem('chunk-reload') || 0);
  if (Date.now() - last < 30_000) return false;
  sessionStorage.setItem('chunk-reload', String(Date.now()));
  window.location.reload();
  return true;
}

function page(load: () => Promise<{ default: ComponentType }>) {
  return lazy(() =>
    load()
      // Vite resolves to undefined when the vite:preloadError handler started a
      // reload: keep waiting for the reload instead of crashing on .default.
      .then((m) => m ?? new Promise<never>(() => undefined))
      .catch((err) => {
      // Reloading: keep showing the current screen (no error flash, no report).
      if (isStaleBuildError(err) && reloadForNewBuild()) return new Promise<never>(() => undefined);
      throw err;
    }),
  );
}

const P = {
  Products: page(() => import('../pages/Products')),
  ProductDetail: page(() => import('../pages/ProductDetail')),
  Training: page(() => import('../pages/Training')),
  Contact: page(() => import('../pages/Contact')),
  Disease: page(() => import('../pages/DiseaseDetection')),
  Climate: page(() => import('../pages/Climate')),
  Login: page(() => import('../pages/auth/Login')),
  Register: page(() => import('../pages/auth/Register')),
  Forgot: page(() => import('../pages/auth/ForgotPassword')),
  Reset: page(() => import('../pages/auth/ResetPassword')),
  Dashboard: page(() => import('../pages/account/Dashboard')),
  MyOrders: page(() => import('../pages/account/MyOrders')),
  Receipt: page(() => import('../pages/account/Receipt')),
  Profile: page(() => import('../pages/account/Profile')),
  Notifications: page(() => import('../pages/account/Notifications')),
  UploadProduct: page(() => import('../pages/account/UploadProduct')),
  PublicProfile: page(() => import('../pages/PublicProfile')),
  Blog: page(() => import('../pages/Blog')),
  BlogPost: page(() => import('../pages/BlogPost')),
  NotFound: page(() => import('../pages/NotFound')),
  AdminDashboard: page(() => import('../pages/admin/Dashboard')),
  AdminMessages: page(() => import('../pages/admin/Messages')),
  AdminReply: page(() => import('../pages/admin/ReplyMessage')),
  AdminProducts: page(() => import('../pages/admin/Products')),
  AdminProductForm: page(() => import('../pages/admin/ProductForm')),
  AdminOrders: page(() => import('../pages/admin/Orders')),
  AdminUsers: page(() => import('../pages/admin/Users')),
  AdminUserNew: page(() => import('../pages/admin/UserNew')),
  AdminUserDetail: page(() => import('../pages/admin/UserDetail')),
  AdminAudit: page(() => import('../pages/admin/Audit')),
  AdminMessageUser: page(() => import('../pages/admin/MessageUser')),
  AdminNotify: page(() => import('../pages/admin/Notify')),
  AdminResets: page(() => import('../pages/admin/ResetRequests')),
  AdminErrors: page(() => import('../pages/admin/Errors')),
  AdminTraining: page(() => import('../pages/admin/Training')),
  AdminCms: page(() => import('../pages/admin/Cms')),
  AdminBlog: page(() => import('../pages/admin/BlogList')),
  AdminBlogForm: page(() => import('../pages/admin/BlogForm')),
  ChiefDashboard: page(() => import('../pages/chief/Dashboard')),
  ChiefTestEmail: page(() => import('../pages/chief/TestEmail')),
  ChiefSubscriptions: page(() => import('../pages/chief/Subscriptions')),
  ChiefRoles: page(() => import('../pages/chief/Roles')),
  Pos: page(() => import('../pages/pos/Till')),
  PosSales: page(() => import('../pages/pos/Sales')),
  PosReceipt: page(() => import('../pages/pos/Receipt')),
  PosSummary: page(() => import('../pages/pos/Summary')),
};

/** Last-resort error screen for a crashed route; reports it to the Error Console. */
function RouteError() {
  const err = useRouteError();
  if (isRouteErrorResponse(err) && err.status === 404) return <P.NotFound />;
  const e = err as Error;
  // Old tab after a deploy: not a bug, just ask for a reload. Not reported.
  if (isStaleBuildError(err)) {
    return (
      <div className="container mx-auto px-4 py-10">
        <div className="mx-auto max-w-md rounded-lg border border-amber-300 bg-amber-50 p-5 text-center">
          <h1 className="text-lg font-bold text-amber-900">A new version of the site is available</h1>
          <p className="mt-1 text-sm text-amber-900">Reload the page to continue.</p>
          <button type="button" onClick={() => window.location.reload()} className="btn-primary mt-3">Reload</button>
        </div>
      </div>
    );
  }
  if (!(err instanceof ApiError)) {
    void api('/api/client-errors', {
      body: { message: String(e?.message || err).slice(0, 500), stack: e?.stack?.slice(0, 6000), path: window.location.pathname },
    }).catch(() => undefined);
  }
  return (
    <div className="container mx-auto px-4 py-10">
      <ErrorState error={err instanceof ApiError ? err : new ApiError(500, "Something went wrong on our side. Our team has been notified.")} onRetry={() => window.location.reload()} />
    </div>
  );
}

const g = (el: ReactNode, check?: Parameters<typeof Guard>[0]['check'], deny?: string) => <Guard check={check} deny={deny}>{el}</Guard>;

export const router = createBrowserRouter([
  {
    element: <MainLayout />,
    errorElement: <RouteError />,
    children: [
      { path: '/', element: <Home /> },
      { path: '/products', element: <P.Products /> },
      { path: '/product/:id', element: <P.ProductDetail /> },
      { path: '/training', element: <P.Training /> },
      { path: '/contact', element: <P.Contact /> },
      { path: '/disease-detection', element: <P.Disease /> },
      { path: '/climate', element: <P.Climate /> },
      { path: '/blog', element: <P.Blog /> },
      { path: '/blog/:slug', element: <P.BlogPost /> },
      { path: '/u/:username', element: <P.PublicProfile /> },
      { path: '/login', element: <P.Login /> },
      { path: '/register', element: <P.Register /> },
      { path: '/forgot-password', element: <P.Forgot /> },
      { path: '/reset-password/:token', element: <P.Reset /> },

      { path: '/dashboard', element: g(<P.Dashboard />) },
      { path: '/my-orders', element: g(<P.MyOrders />) },
      { path: '/order/:id/receipt', element: g(<P.Receipt />) },
      { path: '/profile', element: g(<P.Profile />) },
      { path: '/notifications', element: g(<P.Notifications />) },
      { path: '/upload-product', element: g(<P.UploadProduct />, canManageProducts, 'You do not have permission to manage products.') },

      { path: '/admin', element: g(<P.AdminDashboard />, isAdmin, 'Admin access required.') },
      { path: '/admin/messages', element: g(<P.AdminMessages />, perm('messages.manage')) },
      { path: '/admin/messages/:id', element: g(<P.AdminReply />, perm('messages.manage')) },
      { path: '/admin/products', element: g(<P.AdminProducts />, perm('products.manage')) },
      { path: '/admin/products/new', element: g(<P.AdminProductForm />, perm('products.manage')) },
      { path: '/admin/products/:id/edit', element: g(<P.AdminProductForm />, perm('products.manage')) },
      { path: '/admin/orders', element: g(<P.AdminOrders />, perm('orders.manage')) },
      { path: '/admin/users', element: g(<P.AdminUsers />, perm('users.read')) },
      { path: '/admin/users/new', element: g(<P.AdminUserNew />, perm('users.create', 'admins.create')) },
      { path: '/admin/users/:id', element: g(<P.AdminUserDetail />, perm('users.read')) },
      { path: '/admin/audit', element: g(<P.AdminAudit />, perm('audit_logs.read')) },
      { path: '/admin/users/:id/message', element: g(<P.AdminMessageUser />, perm('notifications.send')) },
      { path: '/admin/notify', element: g(<P.AdminNotify />, perm('notifications.send')) },
      { path: '/admin/reset-requests', element: g(<P.AdminResets />, perm('users.reset_password')) },
      { path: '/admin/errors', element: g(<P.AdminErrors />, perm('errors.manage')) },
      { path: '/admin/training', element: g(<P.AdminTraining />, perm('training.manage')) },
      { path: '/admin/cms', element: g(<P.AdminCms />, perm('content.manage')) },
      { path: '/admin/blog', element: g(<P.AdminBlog />, perm('content.manage')) },
      { path: '/admin/blog/new', element: g(<P.AdminBlogForm />, perm('content.manage')) },
      { path: '/admin/blog/:id/edit', element: g(<P.AdminBlogForm />, perm('content.manage')) },

      { path: '/chief-admin', element: g(<P.ChiefDashboard />, isChief, 'Chief admin access required.') },
      { path: '/chief-admin/create-admin', element: <Navigate to="/admin/users/new?role=admin" replace /> },
      { path: '/chief-admin/roles', element: g(<P.ChiefRoles />, isChief, 'Chief admin access required.') },
      { path: '/chief-admin/test-email', element: g(<P.ChiefTestEmail />, perm('settings.manage')) },
      { path: '/chief-admin/subscriptions', element: g(<P.ChiefSubscriptions />, perm('subscriptions.manage')) },

      { path: '/pos', element: g(<P.Pos />, canPos, 'Point-of-sale access required.') },
      { path: '/pos/sales', element: g(<P.PosSales />, canPos, 'Point-of-sale access required.') },
      { path: '/pos/sale/:id/receipt', element: g(<P.PosReceipt />, canPos, 'Point-of-sale access required.') },
      { path: '/pos/summary', element: g(<P.PosSummary />, canManagePos, 'Administrator access required for that action.') },

      { path: '*', element: <P.NotFound /> },
    ],
  },
]);
