import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { AdminNav } from '../../components/AdminNav';
import { Empty, ErrorState, PageHeader, Spinner, StatusBadge } from '../../components/ui';
import { useAction } from '../../hooks/useAction';
import { useSeo } from '../../hooks/useSeo';
import { api } from '../../services/api';
import { date } from '../../utils/format';

type Req = {
  id: string; status: string; identifier: string; contactPhone: string; createdAt: string; handledAt: string | null;
  handledBy: string; user: { id: string; username: string; email: string } | null; whatsapp: string;
};

function RequestCard({ r }: { r: Req }) {
  const [link, setLink] = useState<{ link: string; whatsapp: string } | null>(null);
  const gen = useAction(() => api<{ message: string; link: string; whatsapp: string }>(`/api/admin/reset-requests/${r.id}/link`, { method: 'POST' }), {
    invalidate: [['admin', 'resets']],
    onSuccess: (res) => setLink(res),
  });
  return (
    <div className="card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-semibold">{r.user?.username || 'Unknown account'}</p>
          <p className="text-xs text-slate-400">{date(r.createdAt, true)}</p>
          <p className="mt-1 text-sm">Identifier given: {r.identifier || '-'}</p>
          <p className="text-sm">Contact phone: {r.contactPhone || '-'}</p>
          {r.user && <p className="text-sm">Email on file: {r.user.email}</p>}
        </div>
        <StatusBadge status={r.status} />
      </div>
      {link ? (
        <div className="mt-3 rounded bg-green-50 p-3 text-sm">
          <p className="font-semibold text-green-800">Reset link (valid 1 hour). Share it securely:</p>
          <p className="mt-1 break-all font-mono text-xs">{link.link}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={() => void navigator.clipboard?.writeText(link.link)} className="btn-outline px-3 py-1.5">Copy link</button>
            {link.whatsapp && <a href={link.whatsapp} target="_blank" rel="noopener" className="btn bg-green-600 px-3 py-1.5 text-white">Send on WhatsApp</a>}
          </div>
        </div>
      ) : r.status !== 'handled' ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {r.user ? (
            <button type="button" disabled={gen.isPending} onClick={() => gen.run()} className="btn-primary px-3 py-1.5">Generate reset link</button>
          ) : (
            <p className="text-sm text-slate-600">No matching account — contact the user to verify their details.</p>
          )}
          {r.whatsapp && <a href={r.whatsapp} target="_blank" rel="noopener" className="btn-outline px-3 py-1.5">WhatsApp user</a>}
        </div>
      ) : (
        <p className="mt-2 text-sm text-slate-500">Handled{r.handledBy ? ` by ${r.handledBy}` : ''}{r.handledAt ? ` on ${date(r.handledAt)}` : ''}</p>
      )}
    </div>
  );
}

export default function ResetRequests() {
  useSeo('Password Reset Requests', { noindex: true });
  const [status, setStatus] = useState<'open' | 'handled'>('open');
  const q = useQuery({ queryKey: ['admin', 'resets', status], queryFn: () => api<{ counts: Record<string, number>; requests: Req[] }>(`/api/admin/reset-requests?status=${status}`) });
  return (
    <div>
      <AdminNav />
      <PageHeader title="Password Reset Requests" subtitle="Users who couldn't reset by email or phone. Verify their identity, then generate a link and send it over WhatsApp or call." />
      <div className="mb-4 flex gap-2">
        {(['open', 'handled'] as const).map((s) => (
          <button key={s} type="button" onClick={() => setStatus(s)} className={`rounded-full px-3 py-1.5 text-sm font-semibold ${status === s ? 'bg-amber-600 text-white' : 'bg-white text-slate-700 shadow-sm'}`}>
            {s[0].toUpperCase() + s.slice(1)} ({q.data?.counts[s] ?? 0})
          </button>
        ))}
      </div>
      {q.isPending ? <Spinner /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.data.requests.length ? (
        <div className="grid gap-3 lg:grid-cols-2">{q.data.requests.map((r) => <RequestCard key={r.id} r={r} />)}</div>
      ) : (
        <Empty>{status === 'open' ? 'No pending reset requests.' : 'No handled requests yet.'}</Empty>
      )}
    </div>
  );
}
