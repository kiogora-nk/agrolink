import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { SubscriptionPanel } from '../../components/SubscriptionPanel';
import { Avatar, ErrorState, Spinner, StatusBadge } from '../../components/ui';
import { useMe } from '../../hooks/data';
import { useSeo } from '../../hooks/useSeo';
import { api } from '../../services/api';
import type { Notification, Order } from '../../types';
import { date, kes } from '../../utils/format';

type Data = {
  stats: { orders: number; reviews: number; training: number; notifications: number };
  orders: Order[];
  alerts: Notification[];
  openIssues: Array<{ reference: string; createdAt: string }>;
};

export default function Dashboard() {
  useSeo('Dashboard', { noindex: true });
  const { user } = useMe();
  const q = useQuery({ queryKey: ['dashboard'], queryFn: () => api<Data>('/api/dashboard') });
  if (q.isPending) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  return (
    <div className="space-y-6">
      <div className="card flex items-center gap-4">
        <Avatar user={user} size="h-14 w-14" />
        <div>
          <h1 className="text-2xl font-bold">Dashboard</h1>
          <p className="text-slate-600">Welcome back, {user?.username}!</p>
        </div>
      </div>

      <SubscriptionPanel />

      {d.openIssues.length > 0 && (
        <div className="rounded border border-amber-300 bg-amber-50 p-4">
          <h2 className="font-bold text-amber-900">We're looking into your reported issue{d.openIssues.length > 1 ? 's' : ''}</h2>
          <p className="text-sm text-amber-900">Our team has been notified and is working on {d.openIssues.length > 1 ? 'these' : 'this'}. You'll get a notification here once resolved.</p>
          <ul className="mt-2 text-sm">
            {d.openIssues.map((i) => <li key={i.reference}>· <span className="font-mono">{i.reference}</span> — reported {date(i.createdAt)}</li>)}
          </ul>
        </div>
      )}

      {d.alerts.length > 0 && (
        <div className="card">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="font-bold">Notifications</h2>
            <Link to="/notifications" className="text-sm font-semibold text-amber-700">View all</Link>
          </div>
          <ul className="space-y-2 text-sm">
            {d.alerts.map((n) => (
              <li key={n.id} className="rounded bg-amber-50 p-2">{n.title && <span className="font-semibold">{n.title}: </span>}{n.message}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {[['Orders', d.stats.orders], ['Reviews', d.stats.reviews], ['Trainings', d.stats.training], ['Notifications', d.stats.notifications]].map(([label, n]) => (
          <div key={label} className="card text-center">
            <div className="text-3xl font-bold text-amber-600">{n}</div>
            <div className="text-sm text-slate-600">{label}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {[['/products', 'Browse Products'], ['/my-orders', 'My Orders'], ['/profile', 'Edit Profile'], ['/profile#change-password', 'Change Password']].map(([to, label]) => (
          <Link key={to} to={to} className="card text-center font-semibold text-slate-800 transition hover:shadow-md">{label}</Link>
        ))}
      </div>

      <div className="card">
        <h2 className="mb-4 text-xl font-bold">Recent Orders</h2>
        {d.orders.length ? (
          <div className="divide-y">
            {d.orders.map((o) => (
              <div key={o.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div>
                  <p className="font-semibold">Order #{o.id}</p>
                  <p className="text-sm text-slate-600">Product: {o.productName}</p>
                  <p className="text-sm text-slate-600">Quantity: {o.quantity}</p>
                  <p className="text-sm text-slate-600">Total: {kes(o.totalPrice, 2)}</p>
                </div>
                <div className="text-right">
                  <StatusBadge status={o.status} />
                  <p className="mt-1 text-xs text-slate-500">{date(o.createdAt)}</p>
                  <Link to={`/order/${o.id}/receipt`} className="mt-1 block text-sm text-amber-700 hover:underline">Receipt</Link>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-slate-600">No orders yet. <Link to="/products" className="text-amber-700 underline">Start shopping!</Link></p>
        )}
      </div>
    </div>
  );
}
