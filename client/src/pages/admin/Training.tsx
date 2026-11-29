import { useQuery } from '@tanstack/react-query';
import { AdminNav } from '../../components/AdminNav';
import { Empty, ErrorState, PageHeader, Spinner } from '../../components/ui';
import { useSeo } from '../../hooks/useSeo';
import { api } from '../../services/api';
import { date, titleCase, waLink } from '../../utils/format';
import { TrainingStatus, type Training } from './Dashboard';

export default function AdminTraining() {
  useSeo('Training Sessions - Admin', { noindex: true });
  const q = useQuery({ queryKey: ['admin', 'training'], queryFn: () => api<{ sessions: Training[] }>('/api/admin/training') });
  return (
    <div>
      <AdminNav />
      <PageHeader title="Training Session Requests" />
      {q.isPending ? <Spinner /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.data.sessions.length ? (
        <div className="grid gap-3 lg:grid-cols-2">
          {q.data.sessions.map((t) => (
            <div key={t.id} className="card p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{t.name}</p>
                  <p className="text-sm text-slate-600">
                    <a href={`tel:${t.phone}`} className="text-amber-700">{t.phone}</a>
                    {t.email && <> · <a href={`mailto:${t.email}`} className="text-amber-700">{t.email}</a></>}
                  </p>
                  <p className="text-sm">{titleCase(t.sessionType)} · Preferred {t.preferredDate ? date(t.preferredDate) : '-'}</p>
                  {t.message && <p className="mt-1 text-sm text-slate-700">{t.message}</p>}
                  <p className="text-xs text-slate-400">Requested {date(t.createdAt, true)}</p>
                </div>
                <TrainingStatus t={t} />
              </div>
              {waLink(t.phone) && <a href={waLink(t.phone)} target="_blank" rel="noopener" className="mt-2 inline-block text-sm font-semibold text-green-700">WhatsApp</a>}
            </div>
          ))}
        </div>
      ) : <Empty>No training requests yet.</Empty>}
    </div>
  );
}
