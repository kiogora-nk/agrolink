import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { AdminNav } from '../../components/AdminNav';
import { ErrorState, Spinner } from '../../components/ui';
import { useAction } from '../../hooks/useAction';
import { useSeo } from '../../hooks/useSeo';
import { api } from '../../services/api';
import { date } from '../../utils/format';
import type { Message } from './Messages';

export default function ReplyMessage() {
  useSeo('Reply to Message', { noindex: true });
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ['admin', 'message', id], queryFn: () => api<{ message: Message }>(`/api/admin/messages/${encodeURIComponent(id)}`) });
  const [reply, setReply] = useState('');
  useEffect(() => {
    if (q.data?.message.replyMessage) setReply(q.data.message.replyMessage);
  }, [q.data?.message.replyMessage]);
  const send = useAction(() => api<{ message: string }>(`/api/admin/messages/${id}/reply`, { body: { reply } }), {
    invalidate: [['admin']],
    onSuccess: () => navigate('/admin/messages'),
  });
  if (q.isPending) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const m = q.data.message;
  return (
    <div className="mx-auto max-w-3xl">
      <AdminNav />
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-bold">Reply to Message</h1>
        <Link to="/admin/messages" className="text-sm font-semibold text-amber-700">Back to Messages</Link>
      </div>
      <div className="card space-y-3">
        <div><p className="text-xs uppercase text-slate-500">From</p><p>{m.name} &lt;<a href={`mailto:${m.email}`} className="text-amber-700">{m.email}</a>&gt;{m.phone && ` · ${m.phone}`}</p></div>
        <div><p className="text-xs uppercase text-slate-500">Subject</p><p>{m.subject || 'General Inquiry'}</p></div>
        <div><p className="text-xs uppercase text-slate-500">Message</p><p className="whitespace-pre-line">{m.message}</p><p className="mt-1 text-xs text-slate-400">{date(m.createdAt, true)}</p></div>
        {m.replied && <div className="rounded bg-green-50 p-3 text-sm"><p className="font-semibold text-green-800">Already replied</p><p className="whitespace-pre-line text-slate-700">{m.replyMessage}</p></div>}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); if (reply.trim()) send.run(); }} className="card mt-4">
        <label htmlFor="reply" className="label">Your Reply</label>
        <textarea id="reply" rows={6} required value={reply} onChange={(e) => setReply(e.target.value)} className="input" />
        <p className="mt-1 text-xs text-slate-500">Sent by email; also appears in their in-app notifications if they have an account.</p>
        <button type="submit" disabled={send.isPending || !reply.trim()} className="btn-primary mt-3">{send.isPending ? 'Sending…' : 'Send Reply'}</button>
      </form>
    </div>
  );
}
