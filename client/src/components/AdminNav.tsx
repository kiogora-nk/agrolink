import { NavLink } from 'react-router';
import { useMe } from '../hooks/data';

/** Horizontal, scrollable admin menu (thumb-friendly on phones). */
export function AdminNav() {
  const { user } = useMe();
  const links: Array<[string, string]> = [
    ['/admin', 'Dashboard'],
    ['/admin/orders', 'Orders'],
    ['/admin/products', 'Products'],
    ['/admin/messages', 'Messages'],
    ['/admin/training', 'Training'],
    ['/admin/users', 'Users'],
    ['/admin/blog', 'Blog'],
    ['/admin/cms', 'Site Content'],
    ['/admin/notify', 'Notify'],
    ['/admin/reset-requests', 'Resets'],
    ['/admin/errors', 'Errors'],
  ];
  if (user?.can.chief) links.unshift(['/chief-admin', 'Chief Admin']);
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
