import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { useAction } from '../../hooks/useAction';
import { useSeo } from '../../hooks/useSeo';
import { api } from '../../services/api';

type ForgotRes = { message: string; maskedEmail?: string; showAdminOption?: boolean; tone?: string };

export default function ForgotPassword() {
  useSeo('Forgot Password', { noindex: true });
  const navigate = useNavigate();
  const [method, setMethod] = useState<'email' | 'phone'>('email');
  const [identifier, setIdentifier] = useState('');
  const [result, setResult] = useState<ForgotRes | null>(null);
  const [adminId, setAdminId] = useState('');
  const [contactPhone, setContactPhone] = useState('');

  const forgot = useAction((v: { method: string; identifier: string }) => api<ForgotRes>('/api/auth/forgot-password', { body: v }), {
    silent: true,
    onSuccess: (r) => {
      setResult(r);
      setAdminId(identifier);
    },
  });
  const adminHelp = useAction(() => api<{ message: string }>('/api/auth/admin-reset-request', { body: { identifier: adminId, contactPhone } }), {
    onSuccess: () => navigate('/login'),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    forgot.run({ method, identifier: identifier.trim() });
  };
  const tab = (active: boolean) => `rounded-md py-2 text-sm font-semibold ${active ? 'bg-white text-amber-800 shadow' : 'text-slate-600'}`;

  return (
    <div className="mx-auto max-w-md">
      <div className="rounded-lg bg-white p-6 shadow-md md:p-8">
        <h1 className="text-2xl font-bold text-slate-900">Reset Password</h1>
        <p className="mt-1 text-slate-600">Choose how you'd like to recover your account.</p>
        <div className="mt-5 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1" role="tablist">
          <button type="button" role="tab" aria-selected={method === 'email'} className={tab(method === 'email')} onClick={() => setMethod('email')}>By Email</button>
          <button type="button" role="tab" aria-selected={method === 'phone'} className={tab(method === 'phone')} onClick={() => setMethod('phone')}>By Phone</button>
        </div>
        <form onSubmit={submit} className="mt-4 space-y-3">
          <p className="text-sm text-slate-600">
            {method === 'email'
              ? "We'll email you a secure link to set a new password."
              : 'Enter your registered phone number. For your security, the reset link is sent to the email address on your account.'}
          </p>
          <label htmlFor="f-id" className="sr-only">{method === 'email' ? 'Email or username' : 'Phone number'}</label>
          <input id="f-id" type={method === 'phone' ? 'tel' : 'text'} required value={identifier} onChange={(e) => setIdentifier(e.target.value)} className="input" placeholder={method === 'email' ? 'Your email or username' : 'e.g. 0712345678'} />
          <button type="submit" disabled={forgot.isPending || !identifier.trim()} className="btn-primary w-full py-3">
            {forgot.isPending ? 'Sending…' : method === 'email' ? 'Send Reset Link' : 'Find My Account'}
          </button>
        </form>
        {result && (
          <div className={`mt-4 rounded border p-3 text-sm ${result.tone === 'info' ? 'border-sky-300 bg-sky-50 text-sky-900' : 'border-green-300 bg-green-50 text-green-800'}`} role="status">
            {result.message}
          </div>
        )}
        {result?.showAdminOption && (
          <div className="mt-6 rounded border border-amber-200 bg-amber-50 p-4">
            <p className="font-semibold text-slate-900">Still can't get in?</p>
            <p className="mt-1 text-sm text-slate-700">
              If you no longer have access to your email, ask our team to help reset it. This is the last-resort option — we'll contact you by phone or WhatsApp to verify your identity.
            </p>
            <form onSubmit={(e) => { e.preventDefault(); adminHelp.run(); }} className="mt-3 space-y-2">
              <input required value={adminId} onChange={(e) => setAdminId(e.target.value)} className="input" placeholder="Your username, email or phone" aria-label="Your username, email or phone" />
              <input type="tel" value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} className="input" placeholder="Best phone/WhatsApp number to reach you" aria-label="Best phone or WhatsApp number" />
              <button type="submit" disabled={adminHelp.isPending} className="btn-dark w-full py-2.5">{adminHelp.isPending ? 'Sending…' : 'Request Admin Help'}</button>
            </form>
          </div>
        )}
        <div className="mt-6 text-center text-sm">
          <Link to="/login" className="text-amber-700 hover:underline">Back to Login</Link>
        </div>
      </div>
    </div>
  );
}
