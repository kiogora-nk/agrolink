import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { AdminNav } from '../../components/AdminNav';
import { Spinner } from '../../components/ui';
import { useMe } from '../../hooks/data';
import { useAction } from '../../hooks/useAction';
import { useSeo } from '../../hooks/useSeo';
import { api } from '../../services/api';

type Status = { provider: string; configured: boolean; sender: string; smtpServer: string };

export default function TestEmail() {
  useSeo('Test Email', { noindex: true });
  const { user } = useMe();
  const [email, setEmail] = useState(user?.email ?? '');
  const q = useQuery({ queryKey: ['chief', 'email-status'], queryFn: () => api<Status>('/api/chief/email-status') });
  const send = useAction(() => api<{ message: string }>('/api/chief/test-email', { body: { email } }));
  return (
    <div className="mx-auto max-w-xl">
      <AdminNav />
      <h1 className="mb-2 text-2xl font-bold">Test Email Delivery</h1>
      <p className="mb-4 text-sm text-slate-600">Sends a real email through the configured provider so delivery problems can be diagnosed without digging through logs.</p>
      {q.isPending ? <Spinner /> : q.data && (
        <div className="card mb-4 text-sm">
          <p>Provider: <strong>{q.data.provider === 'log' ? 'not set' : q.data.provider}</strong>{q.data.smtpServer && ` (${q.data.smtpServer})`}</p>
          <p>Sender: {q.data.sender || 'not set'}</p>
          <p>Configured: {q.data.configured ? <span className="font-semibold text-green-700">yes</span> : <span className="font-semibold text-red-700">no — set BREVO_API_KEY (recommended) or RESEND_API_KEY in the server environment</span>}</p>
        </div>
      )}
      <form onSubmit={(e) => { e.preventDefault(); send.run(); }} className="card space-y-3">
        <label htmlFor="te" className="label">Send test to</label>
        <input id="te" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="input" placeholder="you@example.com" />
        <button type="submit" disabled={send.isPending || !email} className="btn-primary">{send.isPending ? 'Sending…' : 'Send Test Email'}</button>
      </form>
    </div>
  );
}
