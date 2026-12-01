import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { useConfig, useMe } from '../hooks/data';
import { useAction } from '../hooks/useAction';
import { api, newToken } from '../services/api';
import { date, num } from '../utils/format';

type Txn = { id: string; amount: number; currency: string; method: string; status: string; receipt: string; resultDesc: string; createdAt: string; verifiedAt: string | null };
type Period = { id: string; planName: string; price: number; durationDays: number; status: string; paymentStatus: string; startAt: string | null; expiresAt: string | null; paymentReference: string; createdAt: string };
type Data =
  | { visible: false }
  | {
      visible: true;
      audience: 'buyer' | 'seller';
      plan: { planName: string; description: string; benefits: string[]; price: number; currency: string; durationDays: number; enforcement: 'block' | 'notify' };
      access: { active: boolean; blocked: boolean; graceUntil: string | null; expiresAt: string | null };
      paymentsAvailable: boolean;
      history: Period[];
      transactions: Txn[];
    };

const days = (n: number) => (n % 365 === 0 ? `${n / 365} year${n === 365 ? '' : 's'}` : n % 30 === 0 ? `${n / 30} month${n === 30 ? '' : 's'}` : `${n} days`);
const TXN_LABEL: Record<string, string> = { initiated: 'Sending…', pending: 'Waiting for PIN', success: 'Paid', failed: 'Failed', cancelled: 'Cancelled' };

/**
 * The subscription section of a buyer's or seller's dashboard. Renders
 * nothing at all unless the chief admin has switched a plan on for this
 * user's group, so while subscriptions are off nobody knows they exist.
 */
export function SubscriptionPanel() {
  const qc = useQueryClient();
  const { user } = useMe();
  const config = useConfig();
  const q = useQuery({ queryKey: ['subscription'], queryFn: () => api<Data>('/api/subscription') });
  const [phone, setPhone] = useState(user?.phone || '');
  const [token, setToken] = useState(newToken);
  const [watching, setWatching] = useState<string | null>(null);

  // Follow a payment until Safaricom settles it (max ~3 minutes).
  const poll = useQuery({
    queryKey: ['subscription', 'txn', watching],
    queryFn: () => api<{ transaction: Txn }>(`/api/subscription/transactions/${watching}`),
    enabled: Boolean(watching),
    refetchInterval: (query) => (['initiated', 'pending'].includes(query.state.data?.transaction.status || 'pending') && query.state.dataUpdateCount < 36 ? 5000 : false),
  });
  const settled = poll.data && !['initiated', 'pending'].includes(poll.data.transaction.status);
  useEffect(() => {
    if (settled) void qc.invalidateQueries({ queryKey: ['subscription'], exact: true });
  }, [settled, qc]);

  const pay = useAction(() => api<{ transaction: Txn; message: string }>('/api/subscription/checkout', { body: { phone, idempotencyKey: token } }), {
    onSuccess: (r) => {
      setWatching(r.transaction.id);
      setToken(newToken());
    },
  });

  if (!q.data || !q.data.visible) return null;
  const d = q.data;
  const who = d.audience === 'seller' ? 'Seller' : 'Buyer';
  const status = d.access.active
    ? { tone: 'border-green-300 bg-green-50 text-green-900', text: `Active until ${date(d.access.expiresAt!)}` }
    : d.access.blocked
      ? { tone: 'border-red-300 bg-red-50 text-red-900', text: 'Payment required' }
      : { tone: 'border-amber-300 bg-amber-50 text-amber-900', text: d.access.graceUntil ? `Free access until ${date(d.access.graceUntil)}` : 'Not subscribed yet' };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    pay.run();
  };
  const t = poll.data?.transaction;

  return (
    <section id="subscription" className="mb-6 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm" aria-labelledby="subTitle">
      <div className="bg-slate-900 p-5 text-white">
        <p className="text-xs font-semibold uppercase tracking-wide text-amber-300">{who} subscription</p>
        <h2 id="subTitle" className="text-xl font-bold">{d.plan.planName}</h2>
        <p className="mt-1 text-2xl font-bold">
          {d.plan.currency} {num(d.plan.price, 0)} <span className="text-sm font-normal text-slate-300">/ {days(d.plan.durationDays)}</span>
        </p>
      </div>
      <div className="space-y-4 p-5">
        <p className={`rounded border px-3 py-2 text-sm font-semibold ${status.tone}`}>{status.text}</p>
        {d.access.blocked && (
          <p className="text-sm text-slate-700">
            {d.audience === 'seller' ? 'Listing new products' : 'Placing orders'} needs an active subscription. Everything else on your account keeps working.
          </p>
        )}
        {d.plan.description && <p className="text-sm text-slate-700">{d.plan.description}</p>}
        {d.plan.benefits.length > 0 && (
          <ul className="space-y-1 text-sm">
            {d.plan.benefits.map((b) => (
              <li key={b} className="flex gap-2"><span aria-hidden="true" className="font-bold text-green-700">✓</span>{b}</li>
            ))}
          </ul>
        )}

        {d.paymentsAvailable ? (
          <form onSubmit={submit} className="rounded-lg border border-slate-200 p-4">
            <label htmlFor="subPhone" className="label">M-Pesa phone number</label>
            <div className="mt-1 flex flex-wrap gap-2">
              <input id="subPhone" type="tel" inputMode="tel" autoComplete="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0712 345 678" className="input mt-0 min-w-0 flex-1" />
              <button type="submit" disabled={pay.isPending || t?.status === 'pending'} className="btn-primary">
                {pay.isPending ? 'Sending…' : d.access.active ? `Renew · KES ${num(d.plan.price, 0)}` : `Pay KES ${num(d.plan.price, 0)}`}
              </button>
            </div>
            <p className="mt-2 text-xs text-slate-500">You will get an M-Pesa prompt on this phone. Enter your PIN to pay. Your subscription starts as soon as M-Pesa confirms the payment.</p>
            {t && (
              <p role="status" className={`mt-3 rounded px-3 py-2 text-sm font-semibold ${t.status === 'success' ? 'bg-green-50 text-green-800' : ['failed', 'cancelled'].includes(t.status) ? 'bg-red-50 text-red-800' : 'bg-amber-50 text-amber-900'}`}>
                {t.status === 'success' ? `Payment received${t.receipt ? ` (receipt ${t.receipt})` : ''}. Thank you!` : t.status === 'pending' || t.status === 'initiated' ? 'Waiting for you to enter your M-Pesa PIN…' : `Payment ${t.status}${t.resultDesc ? `: ${t.resultDesc}` : ''}. You can try again.`}
              </p>
            )}
          </form>
        ) : (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm">
            <p className="font-semibold">How to pay</p>
            <p className="mt-1 text-slate-700">
              Online payment is being set up. To subscribe now, call or WhatsApp us on{' '}
              <a href={`tel:${config.company.phone}`} className="font-semibold text-amber-700 underline">{config.company.phone}</a>
              {' '}and we will activate your subscription as soon as your M-Pesa payment is confirmed.
            </p>
          </div>
        )}

        {(d.history.length > 0 || d.transactions.length > 0) && (
          <details>
            <summary className="cursor-pointer text-sm font-semibold">Subscription history &amp; receipts</summary>
            <div className="table-wrap mt-2">
              <table className="data-table text-sm">
                <thead><tr><th>Date</th><th>Amount</th><th>Status</th><th>Receipt</th><th>Valid until</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {d.transactions.map((x) => {
                    const period = d.history.find((h) => h.paymentReference && h.paymentReference === x.receipt);
                    return (
                      <tr key={x.id}>
                        <td>{date(x.createdAt, true)}</td>
                        <td className="tabular-nums">{x.currency} {num(x.amount, 0)}</td>
                        <td>{TXN_LABEL[x.status] || x.status}</td>
                        <td className="font-mono">{x.receipt || '—'}</td>
                        <td>{period?.expiresAt ? date(period.expiresAt) : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </details>
        )}
      </div>
    </section>
  );
}
