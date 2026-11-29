import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { AdminNav } from '../../components/AdminNav';
import { ErrorState, Spinner } from '../../components/ui';
import { useToast } from '../../context/ToastContext';
import { useAction } from '../../hooks/useAction';
import { useSeo } from '../../hooks/useSeo';
import { api } from '../../services/api';

type U = { id: string; username: string; email: string; phone: string; role: string };

export default function MessageUser() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { notify } = useToast();
  const q = useQuery({ queryKey: ['admin', 'user', id], queryFn: () => api<{ user: U }>(`/api/admin/users/${encodeURIComponent(id)}`) });
  useSeo(q.data ? `Send Message to ${q.data.user.username}` : 'Send Message', { noindex: true });
  const [subject, setSubject] = useState('Message from BioFarm Fruits');
  const [message, setMessage] = useState('');
  const [sendEmail, setSendEmail] = useState(true);
  const [sendWhatsapp, setSendWhatsapp] = useState(false);
  const send = useAction(
    () => api<{ message: string; whatsapp: string }>(`/api/admin/users/${id}/message`, { body: { subject, message, sendEmail, sendWhatsapp } }),
    {
      silent: true,
      onSuccess: (r) => {
        if (r.whatsapp) {
          notify('Message saved. Tap to send it on WhatsApp:', 'success', { label: 'Open WhatsApp', href: r.whatsapp });
          window.open(r.whatsapp, '_blank', 'noopener');
        } else {
          notify(sendWhatsapp ? `${r.message} (no valid WhatsApp number)` : r.message, 'success');
        }
        navigate('/admin/users');
      },
    },
  );
  if (q.isPending) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const u = q.data.user;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (message.trim()) send.run();
  };
  return (
    <div className="mx-auto max-w-2xl">
      <AdminNav />
      <h1 className="mb-4 text-2xl font-bold">Send Message to {u.username}</h1>
      <div className="card mb-4 text-sm">
        <p><strong>Email:</strong> {u.email}</p>
        <p><strong>Phone:</strong> {u.phone || 'Not provided'}</p>
        <p><strong>Role:</strong> {u.role}</p>
      </div>
      <form onSubmit={submit} className="card space-y-4">
        <div>
          <label htmlFor="m-sub" className="label">Subject</label>
          <input id="m-sub" required value={subject} onChange={(e) => setSubject(e.target.value)} className="input" />
        </div>
        <div>
          <label htmlFor="m-msg" className="label">Message</label>
          <textarea id="m-msg" required rows={6} value={message} onChange={(e) => setMessage(e.target.value)} className="input" placeholder="Write your message here..." />
        </div>
        <p className="text-sm text-slate-600">The message is always saved to the customer's in-app inbox. Optionally also:</p>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={sendEmail} onChange={(e) => setSendEmail(e.target.checked)} className="h-5 w-5" /> Send via email (if available)</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={sendWhatsapp} onChange={(e) => setSendWhatsapp(e.target.checked)} className="h-5 w-5" /> Open a WhatsApp message (if phone number available)</label>
        <div className="flex gap-2">
          <button type="submit" disabled={send.isPending || !message.trim()} className="btn-primary">{send.isPending ? 'Sending…' : 'Send Message'}</button>
          <Link to="/admin/users" className="btn-outline">Cancel</Link>
        </div>
      </form>
    </div>
  );
}
