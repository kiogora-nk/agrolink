import { useQuery } from '@tanstack/react-query';
import { Empty, ErrorState, PageHeader, Spinner } from '../../components/ui';
import { useAction } from '../../hooks/useAction';
import { useSeo } from '../../hooks/useSeo';
import { api } from '../../services/api';
import type { Notification } from '../../types';
import { date } from '../../utils/format';

const KEYS = [['notifications'], ['dashboard']];

export default function Notifications() {
  useSeo('Notifications', { noindex: true });
  const q = useQuery({ queryKey: ['notifications', 'all'], queryFn: () => api<{ notifications: Notification[] }>('/api/notifications') });
  const readOne = useAction((id: string) => api<{ message: string }>(`/api/notifications/${id}/read`, { method: 'POST' }), { invalidate: KEYS, silent: true });
  const readAll = useAction(() => api<{ message: string }>('/api/notifications/read-all', { method: 'POST' }), { invalidate: KEYS });
  const remove = useAction((id: string) => api<{ message: string }>(`/api/notifications/${id}`, { method: 'DELETE' }), { invalidate: KEYS, confirm: 'Delete this notification?' });
  const items = q.data?.notifications ?? [];
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Your Notifications"
        actions={items.some((n) => !n.read) && (
          <button type="button" onClick={() => readAll.run()} disabled={readAll.isPending} className="btn-outline">Mark all as read</button>
        )}
      />
      {q.isPending ? (
        <Spinner />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : items.length ? (
        <div className="space-y-3">
          {items.map((n) => (
            <div key={n.id} className={`card flex items-start justify-between gap-3 ${n.read ? '' : 'border-l-4 border-amber-500'}`}>
              <div className="min-w-0">
                {n.title && <p className="font-semibold text-slate-900">{n.title}</p>}
                <p className="break-words text-slate-700">{n.message}</p>
                <small className="text-slate-400">{date(n.createdAt, true)}</small>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-2">
                {!n.read && (
                  <>
                    <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">New</span>
                    <button type="button" onClick={() => readOne.run(n.id)} className="text-sm font-semibold text-amber-700 hover:underline">Mark read</button>
                  </>
                )}
                <button type="button" onClick={() => remove.run(n.id)} aria-label="Delete notification" className="text-sm text-red-600 hover:underline">Delete</button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <Empty>No notifications yet.</Empty>
      )}
    </div>
  );
}
