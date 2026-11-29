import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { AdminNav } from '../../components/AdminNav';
import { Empty, ErrorState, PageHeader, Spinner } from '../../components/ui';
import { useAction } from '../../hooks/useAction';
import { useSeo } from '../../hooks/useSeo';
import { api } from '../../services/api';
import { date, truncate } from '../../utils/format';

export type Message = {
  id: string; name: string; email: string; phone: string; subject: string; message: string;
  read: boolean; replied: boolean; replyMessage: string; createdAt: string;
};

export default function Messages() {
  useSeo('Contact Messages - Admin', { noindex: true });
  const q = useQuery({ queryKey: ['admin', 'messages'], queryFn: () => api<{ messages: Message[] }>('/api/admin/messages') });
  const markRead = useAction((id: string) => api<{ message: string }>(`/api/admin/messages/${id}/read`, { method: 'POST' }), { invalidate: [['admin']] });
  const remove = useAction((id: string) => api<{ message: string }>(`/api/admin/messages/${id}`, { method: 'DELETE' }), { invalidate: [['admin']], confirm: 'Delete this message permanently?' });
  return (
    <div>
      <AdminNav />
      <PageHeader title="Contact Messages" />
      {q.isPending ? <Spinner /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.data.messages.length ? (
        <div className="space-y-3">
          {q.data.messages.map((m) => (
            <div key={m.id} className={`card ${m.read ? '' : 'border-l-4 border-amber-500'}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold">{m.name} {m.replied && <span className="ml-1 rounded bg-green-100 px-1.5 text-xs text-green-800">Replied</span>}</p>
                  <p className="text-sm text-slate-600"><a href={`mailto:${m.email}`} className="text-amber-700">{m.email}</a>{m.phone && <> · <a href={`tel:${m.phone}`} className="text-amber-700">{m.phone}</a></>}</p>
                  <p className="mt-1 font-medium">{m.subject || 'No subject'}</p>
                  <p className="text-sm text-slate-700">{truncate(m.message, 160)}</p>
                  <p className="mt-1 text-xs text-slate-400">{date(m.createdAt, true)}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {!m.read ? (
                    <button type="button" onClick={() => markRead.run(m.id)} className="btn-outline px-3 py-1.5">Mark Read</button>
                  ) : (
                    <span className="self-center text-xs text-slate-400">Read</span>
                  )}
                  <Link to={`/admin/messages/${m.id}`} className="btn-primary px-3 py-1.5">{m.replied ? 'Reply again' : 'Reply'}</Link>
                  <button type="button" onClick={() => remove.run(m.id)} className="btn-danger px-3 py-1.5">Delete</button>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : <Empty>No messages yet.</Empty>}
    </div>
  );
}
