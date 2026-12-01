import { NavLink } from 'react-router';
import { useCan, useMe } from '../hooks/data';

/**
 * Horizontal, scrollable admin menu (thumb-friendly on phones). Shows only the
 * areas this person's permissions open; the API refuses the rest regardless.
 */
const LINKS: Array<[string, string, string[]]> = [
  ['/admin', 'Dashboard', []],
  ['/admin/orders', 'Orders', ['orders.manage']],
  ['/admin/products', 'Products', ['products.manage']],
  ['/admin/messages', 'Messages', ['messages.manage']],
  ['/admin/training', 'Training', ['training.manage']],
  ['/admin/users', 'Users', ['users.read']],
  ['/admin/blog', 'Blog', ['content.manage']],
  ['/admin/cms', 'Site Content', ['content.manage']],
  ['/admin/notify', 'Notify', ['notifications.send']],
  ['/admin/reset-requests', 'Resets', ['users.reset_password']],
  ['/admin/errors', 'Errors', ['errors.manage']],
  ['/chief-admin/subscriptions', 'Subscriptions', ['subscriptions.manage']],
  ['/admin/audit', 'Audit log', ['audit_logs.read']],
];

export function AdminNav() {
  const { user } = useMe();
  const can = useCan();
  const links = LINKS.filter(([, , perms]) => !perms.length || can(...perms));
  if (user?.can.chief) links.unshift(['/chief-admin', 'Chief Admin', []]);
  return (
    <nav className="no-print -mx-4 mb-6 overflow-x-auto px-4" aria-label="Admin">
      <div className="flex w-max gap-2">
        {links.map(([to, label]) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/admin'}
            className={({ isActive }) =>
              `whitespace-nowrap rounded-full px-4 py-2 text-sm font-semibold ${isActive ? 'bg-slate-900 text-amber-300' : 'bg-white text-slate-700 shadow-sm hover:bg-slate-100'}`
            }
          >
            {label}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
