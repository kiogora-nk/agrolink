import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { AdminNav } from '../../components/AdminNav';
import { useConfirm } from '../../context/ConfirmContext';
import { useAction } from '../../hooks/useAction';
import { useSeo } from '../../hooks/useSeo';
import { api } from '../../services/api';

export default function Notify() {
  useSeo('Send Notification', { noindex: true });
  const navigate = useNavigate();
  const targets = useQuery({ queryKey: ['admin', 'notify-targets'], queryFn: () => api<{ users: Array<{ id: string; username: string; role: string }> }>('/api/admin/notify/targets') });
  const [userId, setUserId] = useState('');
  const [title, setTitle] = useState('Notification');
  const [message, setMessage] = useState('');
  const send = useAction(() => api<{ message: string }>('/api/admin/notify', { body: { userId, title, message } }), { onSuccess: () => navigate('/admin') });
  const confirm = useConfirm();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!message.trim()) return;
    if (!userId && !(await confirm('Send this notification to ALL active users?'))) return;
    send.run();
  };
  return (
    <div className="mx-auto max-w-2xl">
      <AdminNav />
      <h1 className="mb-4 text-2xl font-bold">Send Notification</h1>
      <form onSubmit={submit} className="card space-y-4">
        <div>
          <label htmlFor="n-to" className="label">Recipient</label>
          <select id="n-to" value={userId} onChange={(e) => setUserId(e.target.value)} className="input">
            <option value="">All Active Users</option>
            {(targets.data?.users ?? []).map((u) => <option key={u.id} value={u.id}>{u.username} ({u.role})</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="n-title" className="label">Title</label>
          <input id="n-title" required value={title} onChange={(e) => setTitle(e.target.value)} className="input" />
        </div>
        <div>
          <label htmlFor="n-msg" className="label">Message</label>
          <textarea id="n-msg" required rows={4} value={message} onChange={(e) => setMessage(e.target.value)} className="input" placeholder="Notification message" />
        </div>
        <div className="flex gap-2">
          <button type="submit" disabled={send.isPending || !message.trim()} className="btn-primary">{send.isPending ? 'Sending…' : 'Send'}</button>
          <Link to="/admin" className="btn-outline">Cancel</Link>
        </div>
      </form>
    </div>
  );
}
