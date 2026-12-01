import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { AdminNav } from '../../components/AdminNav';
import { ErrorState, Spinner } from '../../components/ui';
import { useToast } from '../../context/ToastContext';
import { useMe } from '../../hooks/data';
import { useAction } from '../../hooks/useAction';
import { useSeo } from '../../hooks/useSeo';
import { ApiError, api, download } from '../../services/api';
import { kes } from '../../utils/format';

type Data = { stats: Record<string, number> };

export default function ChiefDashboard() {
  useSeo('Chief Admin', { noindex: true });
  const { user } = useMe();
  const { notify } = useToast();
  const q = useQuery({ queryKey: ['chief', 'dashboard'], queryFn: () => api<Data>('/api/chief/dashboard') });
  const send = useAction(() => api<{ message: string }>('/api/chief/reports/send', { method: 'POST', timeoutMs: 180_000 }), {
    confirm: "Email last month's statements to every customer and the system report to you now?",
  });
  const [downloading, setDownloading] = useState(false);
  const preview = async () => {
    setDownloading(true);
    try {
      await download('/api/chief/reports/preview.pdf', 'system_report_last_month.pdf');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'The report could not be downloaded.', 'error');
    } finally {
      setDownloading(false);
    }
  };
  const s = q.data?.stats;
  return (
    <div>
      <AdminNav />
      <div className="mb-6 rounded bg-slate-900 p-6 text-white">
        <p className="text-sm font-semibold uppercase tracking-wide text-amber-300">Chief Admin</p>
        <h1 className="text-3xl font-bold">Control Center</h1>
        {user?.batchNumber && <p className="mt-2 inline-block rounded bg-amber-400 px-2 py-1 text-xs font-bold text-slate-900">Batch No. {user.batchNumber}</p>}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="card">
          <h2 className="text-lg font-bold">People &amp; access</h2>
          <p className="mt-1 text-sm text-slate-600">Add and manage accounts, appoint admins, decide what each role may do, and see who did what. Verify members and grant batch numbers from a user's page.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link to="/admin/users" className="btn-primary">Users</Link>
            <Link to="/admin/users/new?role=admin" className="btn-outline">Add admin</Link>
            <Link to="/chief-admin/roles" className="btn-outline">Roles &amp; permissions</Link>
            <Link to="/admin/audit" className="btn-outline">Audit log &amp; sign-ins</Link>
          </div>
        </div>
        <div className="card">
          <h2 className="text-lg font-bold">Subscriptions</h2>
          <p className="mt-1 text-sm text-slate-600">Prepare buyer and seller subscription prices and switch them on when the marketplace is ready. Off until you activate it.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link to="/chief-admin/subscriptions" className="btn-primary">Subscription management</Link>
          </div>
        </div>
        <div className="card">
          <h2 className="text-lg font-bold">Monthly reports</h2>
          <p className="mt-1 text-sm text-slate-600">Statements go to every customer; the full system report comes to you. They are also sent automatically each month.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={() => send.run()} disabled={send.isPending} className="btn-primary">{send.isPending ? 'Sending…' : 'Send monthly reports now'}</button>
            <button type="button" onClick={preview} disabled={downloading} className="btn-outline">{downloading ? 'Preparing…' : "Download last month's report (PDF)"}</button>
          </div>
        </div>
      </div>
      <div className="card mt-4">
        <h2 className="text-lg font-bold">Everything else</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {[['/admin/orders', 'Orders'], ['/admin/products', 'Products'], ['/admin/messages', 'Messages'], ['/admin/blog', 'Blog'], ['/admin/notify', 'Send notification'], ['/chief-admin/test-email', 'Test email delivery'], ['/admin', 'Admin dashboard']].map(([to, l]) => (
            <Link key={to} to={to} className="btn-outline">{l}</Link>
          ))}
        </div>
      </div>
      <h2 className="mb-3 mt-6 text-lg font-bold">At a glance</h2>
      {q.isPending ? <Spinner /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {([
            ['Revenue', kes(s!.revenue), true], ['Orders', s!.orders, false], ['Users', s!.users, false], ['Admins', s!.admins, false],
            ['Farmers', s!.farmers, false], ['Products', s!.products, false], ['Pending products', s!.pendingProducts, true], ['Unread messages', s!.messages, true],
          ] as Array<[string, string | number, boolean]>).map(([label, value, accent]) => (
            <div key={label} className="card p-4">
              <p className="text-xs uppercase tracking-wide text-slate-500">{label}</p>
              <p className={`text-2xl font-bold ${accent ? 'text-amber-700' : 'text-slate-900'}`}>{value}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
