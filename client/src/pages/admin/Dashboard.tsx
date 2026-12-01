import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { AdminNav } from '../../components/AdminNav';
import { OrderStatusControl } from '../../components/OrderStatusControl';
import { ErrorState, Spinner, StatusBadge } from '../../components/ui';
import { useCan, useMe } from '../../hooks/data';
import { useAction } from '../../hooks/useAction';
import { useSeo } from '../../hooks/useSeo';
import { api } from '../../services/api';
import type { Order } from '../../types';
import { date, kes, truncate, waLink } from '../../utils/format';

export type Training = { id: string; name: string; email?: string; phone: string; sessionType: string; preferredDate: string | null; preferredTime: string; message?: string; status: string; createdAt?: string };
type Data = {
  stats: Record<string, number>;
  orderCounts: Record<string, number>;
  trainingCounts: Record<string, number>;
  messages: Array<{ id: string; name: string; subject: string; read: boolean; createdAt: string }>;
  recentOrders: Order[];
  recentTraining: Training[];
};

export function TrainingStatus({ t }: { t: Training }) {
  const update = useAction((status: string) => api<{ message: string }>(`/api/admin/training/${t.id}/status`, { body: { status } }), { invalidate: [['admin']] });
  return (
    <select aria-label={`Status for ${t.name}`} value={t.status} disabled={update.isPending} onChange={(e) => update.run(e.target.value)} className="rounded border border-slate-300 px-2 py-1 text-xs">
      <option value="pending">pending</option>
      <option value="confirmed">confirmed</option>
      <option value="completed">completed</option>
    </select>
  );
}

export default function AdminDashboard() {
  const can = useCan();
  useSeo('Admin Dashboard', { noindex: true });
  const { user } = useMe();
  const q = useQuery({ queryKey: ['admin', 'dashboard'], queryFn: () => api<Data>('/api/admin/dashboard'), refetchInterval: 60_000 });
  return (
    <div>
      <AdminNav />
      <h1 className="mb-4 text-3xl font-bold">Admin Dashboard</h1>
      {user?.can.chief && <Link to="/chief-admin" className="mb-4 inline-block font-semibold text-amber-700 underline">Chief Admin Control Center</Link>}
      {q.isPending ? (
        <Spinner />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <div className="space-y-8">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {([
              ['Products', q.data.stats.products, '/admin/products'],
              ['Pending', q.data.stats.pendingProducts, '/admin/products'],
              ['Orders', q.data.stats.orders, '/admin/orders'],
              ['Users', q.data.stats.users, '/admin/users'],
              ['Unread messages', q.data.stats.messages, '/admin/messages'],
              ['Training requests', q.data.stats.training, '/admin/training'],
              ['Blog posts', q.data.stats.posts, '/admin/blog'],
              ['Reviews', q.data.stats.reviews, null],
              ['Open errors', q.data.stats.openErrors, '/admin/errors'],
              ['Reset requests', q.data.stats.resetRequests, '/admin/reset-requests'],
            ] as Array<[string, number, string | null]>).map(([label, value, to]) => (
              <div key={label} className="card p-4">
                <p className="text-xs uppercase tracking-wide text-slate-500">{label}</p>
                <p className="text-2xl font-bold text-slate-900">{value || 0}</p>
                {to && <Link to={to} className="text-xs font-semibold text-amber-700">View</Link>}
              </div>
            ))}
          </div>

          <div className="card">
            <h2 className="mb-3 text-lg font-bold">Quick Actions</h2>
            <div className="flex flex-wrap gap-2">
              {([
                ['/admin/products/new', 'Add Product', ['products.manage']],
                ['/admin/orders', 'Manage Orders', ['orders.manage']],
                ['/admin/cms', 'Edit Site Content', ['content.manage']],
                ['/admin/blog', 'Manage Blog', ['content.manage']],
                ['/admin/messages', 'Messages', ['messages.manage']],
                ['/admin/notify', 'Send Notification', ['notifications.send']],
                ['/admin/users', 'Users', ['users.read']],
                ['/admin/users/new', 'Add User', ['users.create', 'admins.create']],
                ['/admin/errors', 'Error Console', ['errors.manage']],
                ['/admin/reset-requests', `Reset Requests${q.data.stats.resetRequests ? ` (${q.data.stats.resetRequests})` : ''}`, ['users.reset_password']],
                ['/admin/audit', 'Audit log', ['audit_logs.read']],
              ] as Array<[string, string, string[]]>).filter(([, , p]) => can(...p)).map(([to, label], i) => (
                <Link key={to} to={to} className={i === 0 ? 'btn-primary' : 'btn-outline'}>{label}</Link>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-xl font-bold">
                Orders {q.data.orderCounts.pending ? <span className="ml-2 rounded bg-yellow-100 px-2 py-0.5 text-sm text-yellow-800">{q.data.orderCounts.pending} pending</span> : null}
              </h2>
              <Link to="/admin/orders" className="text-sm font-semibold text-amber-700">Manage all orders</Link>
            </div>
            {q.data.recentOrders.length ? (
              <div className="space-y-3">
                {q.data.recentOrders.map((o) => {
                  const wa = waLink(o.deliveryPhone || o.user?.phone);
                  return (
                    <div key={o.id} className="card p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-mono text-sm font-semibold">{o.receiptNumber || o.id}</p>
                          <p className="font-semibold">{o.user?.username || 'User'} <span className="font-normal text-slate-500">{o.deliveryPhone || o.user?.phone || '-'}</span></p>
                          <p className="text-sm text-slate-700">{o.productName} &times; {o.quantity} &mdash; {kes(o.totalPrice)}</p>
                          <p className="text-sm text-slate-500" title={o.deliveryAddress}>{o.deliveryAddress ? truncate(o.deliveryAddress, 60) : 'No delivery address'}</p>
                        </div>
                        <StatusBadge status={o.status} />
                      </div>
                      <div className="mt-3 flex flex-wrap items-center gap-3">
                        <OrderStatusControl order={o} compact />
                        {wa && <a href={wa} target="_blank" rel="noopener" className="text-sm font-semibold text-green-700">WhatsApp</a>}
                        <Link to={`/order/${o.id}/receipt`} className="text-sm font-semibold text-amber-700">Receipt</Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="card text-slate-600">No orders yet.</p>
            )}
          </div>

          <div>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-xl font-bold">
                Training Requests {q.data.trainingCounts.pending ? <span className="ml-2 rounded bg-yellow-100 px-2 py-0.5 text-sm text-yellow-800">{q.data.trainingCounts.pending} pending</span> : null}
              </h2>
              <Link to="/admin/training" className="text-sm font-semibold text-amber-700">Manage all training requests</Link>
            </div>
            {q.data.recentTraining.length ? (
              <div className="table-wrap">
                <table className="data-table">
                  <thead><tr><th>Name</th><th>Phone</th><th>Type</th><th>Preferred</th><th>Status</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {q.data.recentTraining.map((t) => (
                      <tr key={t.id}>
                        <td>{t.name}</td>
                        <td><a href={`tel:${t.phone}`} className="text-amber-700">{t.phone}</a></td>
                        <td>{t.sessionType}</td>
                        <td>{t.preferredDate ? date(t.preferredDate) : '-'}{t.preferredTime ? ` · ${t.preferredTime}` : ''}</td>
                        <td><TrainingStatus t={t} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="card text-slate-600">No training requests yet.</p>
            )}
          </div>

          <div>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-xl font-bold">Messages &amp; Notifications</h2>
              <Link to="/admin/messages" className="text-sm font-semibold text-amber-700">View all messages</Link>
            </div>
            {q.data.messages.length ? (
              <div className="card divide-y p-0">
                {q.data.messages.map((m) => (
                  <div key={m.id} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <p className={`font-semibold ${m.read ? 'text-slate-700' : 'text-slate-900'}`}>{m.name}{!m.read && <span className="ml-2 rounded bg-amber-100 px-1.5 text-xs text-amber-800">new</span>}</p>
                      <p className="truncate text-sm text-slate-500" title={m.subject}>{m.subject}</p>
                    </div>
                    <Link to={`/admin/messages/${m.id}`} className="btn-outline shrink-0 px-3 py-1.5">Reply</Link>
                  </div>
                ))}
              </div>
            ) : (
              <p className="card text-slate-600">No messages yet.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
