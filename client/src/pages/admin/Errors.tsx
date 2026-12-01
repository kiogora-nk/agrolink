import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { AdminNav } from '../../components/AdminNav';
import { Empty, ErrorState, PageHeader, Spinner, StatusBadge } from '../../components/ui';
import { useAction } from '../../hooks/useAction';
import { useSeo } from '../../hooks/useSeo';
import { api } from '../../services/api';
import { date } from '../../utils/format';

type Report = {
  id: string; reference: string; path: string; method: string; errorType: string; detail: string; source: string;
  userNote: string; status: string; createdAt: string; resolvedAt: string | null; user: string; resolvedBy: string;
};

export default function Errors() {
  useSeo('Error Console', { noindex: true });
  const [status, setStatus] = useState<'open' | 'resolved'>('open');
  const q = useQuery({ queryKey: ['admin', 'errors', status], queryFn: () => api<{ counts: Record<string, number>; reports: Report[] }>(`/api/admin/errors?status=${status}`) });
  const resolve = useAction((id: string) => api<{ message: string }>(`/api/admin/errors/${id}/resolve`, { method: 'POST' }), { invalidate: [['admin']] });
  const resolveAll = useAction(() => api<{ message: string }>('/api/admin/errors/resolve-all', { method: 'POST' }), {
    invalidate: [['admin'], ['notifications']],
    confirm: 'Mark ALL open error reports as resolved? Each person who reported one gets a single "resolved" notice.',
  });
  return (
    <div>
      <AdminNav />
      <PageHeader title="Error Console" subtitle="Problems users have hit. Read the detail, fix the cause, then mark resolved." />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {(['open', 'resolved'] as const).map((s) => (
          <button key={s} type="button" onClick={() => setStatus(s)} className={`rounded-full px-3 py-1.5 text-sm font-semibold ${status === s ? 'bg-amber-600 text-white' : 'bg-white text-slate-700 shadow-sm'}`}>
            {s[0].toUpperCase() + s.slice(1)} ({q.data?.counts[s] ?? 0})
          </button>
        ))}
        {status === 'open' && (q.data?.counts.open ?? 0) > 1 && (
          <button type="button" onClick={() => resolveAll.run()} disabled={resolveAll.isPending} className="btn-outline ml-auto">
            {resolveAll.isPending ? 'Resolving…' : `Resolve all ${q.data!.counts.open}`}
          </button>
        )}
      </div>
      {q.isPending ? <Spinner /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.data.reports.length ? (
        <div className="space-y-3">
          {q.data.reports.map((r) => (
            <div key={r.id} className="card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-mono font-semibold">{r.reference} <span className="font-sans font-normal text-slate-600">{r.errorType}</span></p>
                <StatusBadge status={r.status} />
              </div>
              <p className="text-sm text-slate-600">{r.method} {r.path} · {r.user ? `by ${r.user}` : 'guest'} · {r.source}</p>
              <p className="text-xs text-slate-400">{date(r.createdAt, true)}</p>
              {r.userNote && <p className="mt-2 rounded bg-amber-50 p-2 text-sm">User said: {r.userNote}</p>}
              <details className="mt-2">
                <summary className="cursor-pointer text-sm font-semibold text-slate-700">Technical detail</summary>
                <pre className="mt-2 max-h-80 overflow-auto rounded bg-slate-900 p-3 text-xs text-slate-100">{r.detail}</pre>
              </details>
              {r.status !== 'resolved' ? (
                <button type="button" disabled={resolve.isPending} onClick={() => resolve.run(r.id)} className="btn bg-green-600 mt-3 px-3 py-1.5 text-white">Mark resolved</button>
              ) : (
                <p className="mt-2 text-sm text-slate-500">Resolved{r.resolvedBy ? ` by ${r.resolvedBy}` : ''}{r.resolvedAt ? ` on ${date(r.resolvedAt)}` : ''}</p>
              )}
            </div>
          ))}
        </div>
      ) : (
        <Empty>{status === 'open' ? "No open errors. Everything's running smoothly." : 'No resolved errors yet.'}</Empty>
      )}
    </div>
  );
}
