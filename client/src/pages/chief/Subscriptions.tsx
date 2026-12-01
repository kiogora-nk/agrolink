import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { AdminNav } from '../../components/AdminNav';
import { ErrorState, FormError, Pagination, Spinner } from '../../components/ui';
import { useAction } from '../../hooks/useAction';
import { useSeo } from '../../hooks/useSeo';
import { api } from '../../services/api';
import { date, num } from '../../utils/format';

type Audience = 'buyer' | 'seller';
type Plan = {
  active: boolean; activatedAt: string | null; planName: string; description: string; benefits: string[]; price: number; currency: 'KES';
  durationDays: number; gracePeriodDays: number; renewalReminderDays: number; enforcement: 'block' | 'notify';
};
type SettingsT = { enabled: boolean; buyer: Plan; seller: Plan };
type Overview = {
  settings: SettingsT; updatedAt: string | null; audienceSize: Record<Audience, number>;
  payments: { provider: string; configured: boolean; environment: string; missing: string[]; callbackUrl: string };
};
type Analytics = {
  subscribedBuyers: number; subscribedSellers: number; counts: Record<'active' | 'expired' | 'pending' | 'cancelled' | 'unpaid', number>;
  pendingPayments: number; revenue: { total: number; buyer: number; seller: number; payments: number };
  conversionRate: Record<Audience, number>; renewalRate: number;
  trend: Array<{ month: string; buyer: number; seller: number; payments: number }>;
};
type Row = { id: string; audience: Audience; planName: string; price: number; status: string; paymentStatus: string; startAt: string | null; expiresAt: string | null; paymentReference: string; createdAt: string; user?: { username: string; email: string } };
type AuditEntry = { id: string; action: string; audience: string; note: string; createdAt: string; admin: string; ip: string; before: unknown; after: unknown };

const DURATIONS = [[7, '1 week'], [30, '1 month'], [90, '3 months'], [180, '6 months'], [365, '1 year']] as const;
const SERIES = { buyer: '#257de0', seller: '#f47230' }; // validated categorical slots 1-2
const WHO: Record<Audience, string> = { buyer: 'Buyers', seller: 'Sellers' };
const ACTION_LABEL: Record<string, string> = { save_config: 'Saved configuration', activate: 'Activated', deactivate: 'Deactivated', manual_payment: 'Recorded payment' };

// --------------------------------------------------------------- dialog
type Ask = { title: string; body: ReactNode; confirm: string; danger?: boolean; run: () => void };
function ConfirmDialog({ ask, onClose }: { ask: Ask | null; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (ask && !d.open) d.showModal();
    if (!ask && d.open) d.close();
  }, [ask]);
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="dlgTitle" className="m-auto w-[min(92vw,28rem)] rounded-xl p-0 shadow-2xl backdrop:bg-slate-900/60">
      {ask && (
        <div className="p-5">
          <h2 id="dlgTitle" className="text-lg font-bold">{ask.title}</h2>
          <div className="mt-2 text-sm text-slate-700">{ask.body}</div>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={onClose} className="btn-outline" autoFocus>Cancel</button>
            <button type="button" onClick={() => { ask.run(); onClose(); }} className={ask.danger ? 'btn-danger' : 'btn-primary'}>{ask.confirm}</button>
          </div>
        </div>
      )}
    </dialog>
  );
}

function Badge({ on, children }: { on: boolean; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${on ? 'bg-green-100 text-green-800' : 'bg-slate-200 text-slate-700'}`}>
      <span aria-hidden="true">{on ? '●' : '○'}</span>{children}
    </span>
  );
}

// --------------------------------------------------------------- plan form
function PlanFields({ a, plan, set }: { a: Audience; plan: Plan; set: (p: Plan) => void }) {
  const id = (f: string) => `${a}-${f}`;
  const field = <K extends keyof Plan>(k: K, v: Plan[K]) => set({ ...plan, [k]: v });
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <label htmlFor={id('name')} className="label">Plan name</label>
        <input id={id('name')} className="input" maxLength={80} value={plan.planName} onChange={(e) => field('planName', e.target.value)} />
      </div>
      <div>
        <label htmlFor={id('price')} className="label">Price</label>
        <div className="mt-1 flex">
          <span className="inline-flex items-center rounded-l border border-r-0 border-slate-300 bg-slate-50 px-3 text-sm font-semibold">KES</span>
          <input id={id('price')} type="number" inputMode="decimal" min={0} step="any" className="input mt-0 rounded-l-none" value={Number.isFinite(plan.price) ? plan.price : ''} onChange={(e) => field('price', e.target.value === '' ? NaN : Number(e.target.value))} />
        </div>
      </div>
      <div>
        <label htmlFor={id('dur')} className="label">Duration</label>
        <select id={id('dur')} className="input" value={plan.durationDays} onChange={(e) => field('durationDays', Number(e.target.value))}>
          {DURATIONS.map(([d, l]) => <option key={d} value={d}>{l}</option>)}
          {!DURATIONS.some(([d]) => d === plan.durationDays) && <option value={plan.durationDays}>{plan.durationDays} days</option>}
        </select>
      </div>
      <div>
        <label htmlFor={id('grace')} className="label">Grace period (days)</label>
        <input id={id('grace')} type="number" inputMode="numeric" min={0} max={90} className="input" value={plan.gracePeriodDays} onChange={(e) => field('gracePeriodDays', Number(e.target.value))} />
        <p className="mt-1 text-xs text-slate-500">Free access after activation, and after a subscription ends.</p>
      </div>
      <div>
        <label htmlFor={id('remind')} className="label">Renewal reminder (days before)</label>
        <input id={id('remind')} type="number" inputMode="numeric" min={0} max={30} className="input" value={plan.renewalReminderDays} onChange={(e) => field('renewalReminderDays', Number(e.target.value))} />
      </div>
      <fieldset className="sm:col-span-2">
        <legend className="label">When someone has not paid</legend>
        <div className="mt-1 grid gap-2 sm:grid-cols-2">
          {([['block', a === 'buyer' ? 'Block placing orders' : 'Block listing new products'], ['notify', 'Only show the notice']] as const).map(([v, l]) => (
            <label key={v} className={`flex cursor-pointer items-center gap-2 rounded border-2 px-3 py-2 text-sm font-semibold ${plan.enforcement === v ? 'border-amber-600 bg-amber-50' : 'border-slate-200'}`}>
              <input type="radio" name={id('enf')} value={v} checked={plan.enforcement === v} onChange={() => field('enforcement', v)} />{l}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="sm:col-span-2">
        <label htmlFor={id('desc')} className="label">Why the subscription (shown to users)</label>
        <textarea id={id('desc')} rows={3} maxLength={1000} className="input" value={plan.description} onChange={(e) => field('description', e.target.value)} />
      </div>
      <div className="sm:col-span-2">
        <label htmlFor={id('ben')} className="label">Benefits (one per line)</label>
        <textarea id={id('ben')} rows={3} className="input" value={plan.benefits.join('\n')} onChange={(e) => field('benefits', e.target.value.split('\n'))} />
      </div>
    </div>
  );
}

// --------------------------------------------------------------- chart
function RevenueChart({ trend }: { trend: Analytics['trend'] }) {
  const [tip, setTip] = useState<{ x: number; text: string } | null>(null);
  if (!trend.length) return <p className="py-8 text-center text-sm text-slate-500">No verified subscription payments in this period yet.</p>;
  const max = Math.max(...trend.map((t) => Math.max(t.buyer, t.seller)), 1);
  const H = 160;
  return (
    <div>
      <div className="mb-2 flex gap-4 text-sm" aria-hidden="true">
        {(['buyer', 'seller'] as const).map((a) => (
          <span key={a} className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm" style={{ background: SERIES[a] }} />{WHO[a]}</span>
        ))}
      </div>
      <div className="relative overflow-x-auto" onMouseLeave={() => setTip(null)}>
        <div className="flex min-w-full items-end gap-4 border-b border-slate-300 px-1" style={{ height: H + 4 }} role="img" aria-label="Verified subscription revenue by month, buyers and sellers. Exact figures are in the table below.">
          {trend.map((t) => (
            <div key={t.month} className="flex flex-1 flex-col items-center" style={{ minWidth: 48 }}>
              <div className="flex items-end gap-[2px]" style={{ height: H }}>
                {(['buyer', 'seller'] as const).map((a) => (
                  <div
                    key={a}
                    className="w-4 cursor-default rounded-t sm:w-6"
                    style={{ height: Math.max(t[a] ? 3 : 0, (t[a] / max) * H), background: SERIES[a] }}
                    onMouseEnter={(e) => setTip({ x: (e.currentTarget as HTMLElement).offsetLeft, text: `${t.month} · ${WHO[a]}: KES ${num(t[a], 0)}` })}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="flex gap-4 px-1 pt-1 text-xs text-slate-500">
          {trend.map((t) => <span key={t.month} className="flex-1 text-center" style={{ minWidth: 48 }}>{t.month}</span>)}
        </div>
        {tip && <div className="pointer-events-none absolute top-0 rounded bg-slate-900 px-2 py-1 text-xs text-white shadow" style={{ left: Math.max(0, tip.x - 40) }}>{tip.text}</div>}
      </div>
      <details className="mt-3">
        <summary className="cursor-pointer text-sm font-semibold">Show as table</summary>
        <div className="table-wrap mt-2">
          <table className="data-table text-sm">
            <thead><tr><th>Month</th><th className="text-right">Buyers (KES)</th><th className="text-right">Sellers (KES)</th><th className="text-right">Payments</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {trend.map((t) => <tr key={t.month}><td>{t.month}</td><td className="text-right tabular-nums">{num(t.buyer, 0)}</td><td className="text-right tabular-nums">{num(t.seller, 0)}</td><td className="text-right tabular-nums">{t.payments}</td></tr>)}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="card p-4">
      <p className="text-xs uppercase tracking-wide text-slate-500">{label}</p>
      <p className="text-2xl font-bold tabular-nums text-slate-900">{value}</p>
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

// --------------------------------------------------------------- page
export default function Subscriptions() {
  useSeo('Subscription Management', { noindex: true });
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['chief', 'subs'], queryFn: () => api<Overview>('/api/chief/subscriptions') });
  const [form, setForm] = useState<{ buyer: Plan; seller: Plan } | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  useEffect(() => {
    if (q.data && !form) setForm({ buyer: q.data.settings.buyer, seller: q.data.settings.seller });
  }, [q.data, form]);

  const refresh = [['chief', 'subs'], ['chief', 'subs-analytics'], ['chief', 'subs-list'], ['chief', 'subs-audit']];
  const save = useAction(
    () => api<{ message: string; settings: SettingsT }>('/api/chief/subscriptions/settings', {
      method: 'PUT',
      body: Object.fromEntries((['buyer', 'seller'] as const).map((a) => {
        const { active: _a, activatedAt: _b, ...rest } = form![a];
        return [a, { ...rest, benefits: rest.benefits.map((b) => b.trim()).filter(Boolean) }];
      })),
    }),
    { invalidate: refresh, onSuccess: (r) => setForm({ buyer: r.settings.buyer, seller: r.settings.seller }) },
  );
  const activate = useAction((audience: Audience | 'both') => api<{ message: string }>('/api/chief/subscriptions/activate', { body: { audience, confirm: true } }), { invalidate: refresh });
  const deactivate = useAction((audience: Audience | 'all') => api<{ message: string }>('/api/chief/subscriptions/deactivate', { body: { audience } }), { invalidate: refresh });

  // analytics + lists
  const [range, setRange] = useState({ from: '', to: '', audience: 'all' });
  const an = useQuery({ queryKey: ['chief', 'subs-analytics', range], queryFn: () => api<Analytics>(`/api/chief/subscriptions/analytics?${new URLSearchParams(Object.entries(range).filter(([, v]) => v))}`) });
  const [list, setList] = useState({ status: 'all', audience: 'all', q: '', page: 1 });
  const ls = useQuery({ queryKey: ['chief', 'subs-list', list], queryFn: () => api<{ subscriptions: Row[]; page: number; pages: number; total: number }>(`/api/chief/subscriptions/subscribers?${new URLSearchParams(Object.entries(list).map(([k, v]) => [k, String(v)]))}`) });
  const au = useQuery({ queryKey: ['chief', 'subs-audit'], queryFn: () => api<{ entries: AuditEntry[] }>('/api/chief/subscriptions/audit') });
  const [manual, setManual] = useState({ username: '', receipt: '' });
  const record = useAction(() => api<{ message: string }>('/api/chief/subscriptions/manual-payment', { body: manual }), {
    invalidate: refresh,
    onSuccess: () => setManual({ username: '', receipt: '' }),
  });

  if (q.isPending || !form) return <div><AdminNav /><Spinner /></div>;
  if (q.isError) return <div><AdminNav /><ErrorState error={q.error} onRetry={() => q.refetch()} /></div>;
  const s = q.data.settings;
  const live = (a: Audience) => s.enabled && s[a].active;
  const dirty = JSON.stringify(form) !== JSON.stringify({ buyer: s.buyer, seller: s.seller });

  const confirmActivate = (audience: Audience | 'both') => {
    const targets: Audience[] = audience === 'both' ? ['buyer', 'seller'] : [audience];
    setAsk({
      title: audience === 'both' ? 'Activate buyer and seller subscriptions?' : `Activate ${audience} subscriptions?`,
      confirm: 'Confirm activation',
      body: (
        <>
          {targets.map((t) => (
            <p key={t} className="mb-2">
              <strong>{WHO[t]}</strong> ({q.data.audienceSize[t]} accounts) will see <strong>KES {num(s[t].price, 0)}</strong> per {s[t].durationDays} days and get an in-app announcement.{' '}
              {s[t].enforcement === 'block'
                ? `${s[t].gracePeriodDays > 0 ? `After a ${s[t].gracePeriodDays}-day grace period` : 'Straight away'}, ${t === 'buyer' ? 'ordering' : 'listing new products'} needs an active subscription.`
                : 'Nothing is blocked (notice only).'}
            </p>
          ))}
          {dirty && <p className="font-semibold text-red-700">You have unsaved changes. Activation uses the last SAVED configuration.</p>}
        </>
      ),
      run: () => activate.run(audience),
    });
  };
  const confirmDeactivate = (audience: Audience | 'all') =>
    setAsk({
      title: audience === 'all' ? 'Switch subscriptions OFF for everyone?' : `Deactivate ${audience} subscriptions?`,
      confirm: 'Deactivate',
      danger: true,
      body: <p>Normal access is restored immediately. Prices, plans, subscriber history and payment records are kept.</p>,
      run: () => deactivate.run(audience),
    });

  const submitSave = (e: FormEvent) => {
    e.preventDefault();
    save.run();
  };

  return (
    <div className="space-y-6">
      <AdminNav />
      <ConfirmDialog ask={ask} onClose={() => setAsk(null)} />
      <div className="rounded bg-slate-900 p-6 text-white">
        <p className="text-sm font-semibold uppercase tracking-wide text-amber-300"><Link to="/chief-admin" className="hover:underline">Chief Admin</Link></p>
        <h1 className="text-3xl font-bold">Subscription Management</h1>
        <p className="mt-2 text-sm text-slate-300">Prepare prices in advance. Nothing is visible to users until you activate it.</p>
      </div>

      {/* ------------------------------------------------ master switch */}
      <section className="card" aria-labelledby="statusH">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="statusH" className="text-lg font-bold">Subscription status</h2>
          <span className={`rounded-full px-4 py-1 text-sm font-bold ${s.enabled ? 'bg-green-600 text-white' : 'bg-slate-700 text-white'}`}>{s.enabled ? 'ON' : 'OFF'}</span>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {(['buyer', 'seller'] as const).map((a) => (
            <div key={a} className="rounded-lg border border-slate-200 p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="font-bold">{WHO[a]}</p>
                <Badge on={live(a)}>{live(a) ? 'Live' : 'Off'}</Badge>
              </div>
              <p className="mt-1 text-sm text-slate-600">KES {num(s[a].price, 0)} · {s[a].durationDays} days · {q.data.audienceSize[a]} accounts</p>
              {live(a) && s[a].activatedAt && <p className="text-xs text-slate-500">Live since {date(s[a].activatedAt, true)}</p>}
              <div className="mt-3">
                {live(a) ? (
                  <button type="button" onClick={() => confirmDeactivate(a)} disabled={deactivate.isPending} className="btn-outline w-full">Deactivate {a}s</button>
                ) : (
                  <button type="button" onClick={() => confirmActivate(a)} disabled={activate.isPending} className="btn-primary w-full">Activate {a}s</button>
                )}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {!(live('buyer') && live('seller')) && <button type="button" onClick={() => confirmActivate('both')} disabled={activate.isPending} className="btn-dark">Activate both</button>}
          {s.enabled && <button type="button" onClick={() => confirmDeactivate('all')} disabled={deactivate.isPending} className="btn-danger">Switch everything OFF</button>}
        </div>
        <FormError error={activate.error || deactivate.error} />
      </section>

      {/* ------------------------------------------------ configuration */}
      <form onSubmit={submitSave} className="space-y-4" aria-labelledby="cfgH">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="cfgH" className="text-lg font-bold">Plans &amp; prices</h2>
            <p className="text-sm text-slate-600">Saving does not switch anything on.{q.data.updatedAt ? ` Last saved ${date(q.data.updatedAt, true)}.` : ''}</p>
          </div>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          {(['buyer', 'seller'] as const).map((a) => (
            <section key={a} className="card" aria-label={`${WHO[a]} plan`}>
              <div className="mb-3 flex items-center justify-between">
                <h3 className="font-bold">{a === 'buyer' ? 'Buyer' : 'Seller'} subscription</h3>
                <Badge on={live(a)}>{live(a) ? 'Live' : 'Off'}</Badge>
              </div>
              <PlanFields a={a} plan={form[a]} set={(p) => setForm({ ...form, [a]: p })} />
            </section>
          ))}
        </div>
        <FormError error={save.error} />
        <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center gap-3 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0">
          <button type="submit" disabled={save.isPending || !dirty} className="btn-primary">{save.isPending ? 'Saving…' : 'Save configuration'}</button>
          {dirty ? <span className="text-sm font-semibold text-amber-700">Unsaved changes</span> : <span className="text-sm text-slate-500">All changes saved</span>}
          {dirty && <button type="button" onClick={() => setForm({ buyer: s.buyer, seller: s.seller })} className="text-sm font-semibold text-slate-600 underline">Discard</button>}
        </div>
      </form>

      {/* ------------------------------------------------ payments */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card" aria-labelledby="payH">
          <div className="flex items-center justify-between gap-2">
            <h2 id="payH" className="text-lg font-bold">M-Pesa payments</h2>
            <Badge on={q.data.payments.configured}>{q.data.payments.configured ? `Connected (${q.data.payments.environment})` : 'Not set up'}</Badge>
          </div>
          {q.data.payments.configured ? (
            <p className="mt-2 text-sm text-slate-600">Subscribers pay with an M-Pesa PIN prompt. A subscription starts only after Safaricom confirms the payment to the server.</p>
          ) : (
            <>
              <p className="mt-2 text-sm text-slate-600">Users can't pay online yet; the dashboard tells them to contact you, and you record their payment below. To turn on M-Pesa prompts, add these settings on Render (from the Safaricom Daraja portal):</p>
              <ul className="mt-2 list-inside list-disc font-mono text-xs text-slate-700">{q.data.payments.missing.map((m) => <li key={m}>{m}</li>)}</ul>
            </>
          )}
        </section>
        <section className="card" aria-labelledby="manH">
          <h2 id="manH" className="text-lg font-bold">Record a payment</h2>
          <p className="mt-1 text-sm text-slate-600">For money received to your M-Pesa number or paybill directly. Check the code on your M-Pesa statement first; each code can be used once.</p>
          <form onSubmit={(e) => { e.preventDefault(); record.run(); }} className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <input aria-label="Username" required placeholder="Username" value={manual.username} onChange={(e) => setManual({ ...manual, username: e.target.value })} className="input mt-0" />
            <input aria-label="M-Pesa code" required placeholder="M-Pesa code" maxLength={20} value={manual.receipt} onChange={(e) => setManual({ ...manual, receipt: e.target.value.toUpperCase().trim() })} className="input mt-0 uppercase" />
            <button type="submit" disabled={record.isPending} className="btn-primary">{record.isPending ? 'Saving…' : 'Activate'}</button>
          </form>
          <FormError error={record.error} />
        </section>
      </div>

      {/* ------------------------------------------------ analytics */}
      <section aria-labelledby="anH" className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="anH" className="text-lg font-bold">Analytics</h2>
          <div className="flex flex-wrap items-end gap-2">
            <div><label htmlFor="anFrom" className="label">From</label><input id="anFrom" type="date" className="input" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></div>
            <div><label htmlFor="anTo" className="label">To</label><input id="anTo" type="date" className="input" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></div>
            <div>
              <label htmlFor="anAud" className="label">Group</label>
              <select id="anAud" className="input" value={range.audience} onChange={(e) => setRange({ ...range, audience: e.target.value })}>
                <option value="all">Buyers &amp; sellers</option><option value="buyer">Buyers</option><option value="seller">Sellers</option>
              </select>
            </div>
          </div>
        </div>
        {an.isPending ? <Spinner /> : an.isError ? <ErrorState error={an.error} onRetry={() => an.refetch()} /> : (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Stat label="Subscribed buyers" value={an.data.subscribedBuyers} hint={`${an.data.conversionRate.buyer}% of buyers`} />
              <Stat label="Subscribed sellers" value={an.data.subscribedSellers} hint={`${an.data.conversionRate.seller}% of sellers`} />
              <Stat label="Revenue" value={`KES ${num(an.data.revenue.total, 0)}`} hint={`${an.data.revenue.payments} verified payments`} />
              <Stat label="Renewal rate" value={`${an.data.renewalRate}%`} hint="paid again after a period ended" />
              <Stat label="Buyer revenue" value={`KES ${num(an.data.revenue.buyer, 0)}`} />
              <Stat label="Seller revenue" value={`KES ${num(an.data.revenue.seller, 0)}`} />
              <Stat label="Pending payments" value={an.data.pendingPayments} hint="waiting for M-Pesa" />
              <Stat label="Active / expired" value={`${an.data.counts.active} / ${an.data.counts.expired}`} hint={`${an.data.counts.cancelled} cancelled · ${an.data.counts.unpaid} unpaid`} />
            </div>
            <div className="card">
              <h3 className="mb-3 font-bold">Verified revenue by month (KES)</h3>
              <RevenueChart trend={an.data.trend} />
            </div>
          </>
        )}
      </section>

      {/* ------------------------------------------------ subscribers */}
      <section aria-labelledby="subH" className="space-y-3">
        <h2 id="subH" className="text-lg font-bold">Subscribers</h2>
        <div className="flex flex-wrap gap-2">
          <select aria-label="Status" className="input mt-0 w-auto" value={list.status} onChange={(e) => setList({ ...list, status: e.target.value, page: 1 })}>
            {['all', 'active', 'pending', 'expired', 'cancelled', 'unpaid'].map((v) => <option key={v} value={v}>{v === 'all' ? 'All statuses' : v[0].toUpperCase() + v.slice(1)}</option>)}
          </select>
          <select aria-label="Group" className="input mt-0 w-auto" value={list.audience} onChange={(e) => setList({ ...list, audience: e.target.value, page: 1 })}>
            <option value="all">Buyers &amp; sellers</option><option value="buyer">Buyers</option><option value="seller">Sellers</option>
          </select>
          <input aria-label="Search username or email" placeholder="Search username or email" className="input mt-0 min-w-0 flex-1" value={list.q} onChange={(e) => setList({ ...list, q: e.target.value, page: 1 })} />
        </div>
        {ls.isPending ? <Spinner /> : ls.isError ? <ErrorState error={ls.error} onRetry={() => ls.refetch()} /> : ls.data.subscriptions.length ? (
          <>
            <div className="table-wrap">
              <table className="data-table text-sm">
                <thead><tr><th>User</th><th>Group</th><th>Status</th><th className="text-right">KES</th><th>Receipt</th><th>Expires</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {ls.data.subscriptions.map((r) => (
                    <tr key={r.id}>
                      <td>{r.user?.username || '—'}</td>
                      <td>{r.audience === 'buyer' ? 'Buyer' : 'Seller'}</td>
                      <td>{r.paymentStatus === 'paid' ? (r.status === 'expired' ? 'Expired' : 'Active') : r.status === 'cancelled' ? 'Cancelled' : r.paymentStatus === 'pending' ? 'Pending' : 'Unpaid'}</td>
                      <td className="text-right tabular-nums">{num(r.price, 0)}</td>
                      <td className="font-mono">{r.paymentReference || '—'}</td>
                      <td>{r.expiresAt ? date(r.expiresAt) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={ls.data.page} pages={ls.data.pages} onPage={(p) => setList({ ...list, page: p })} />
          </>
        ) : <p className="rounded bg-white p-4 text-sm text-slate-600">No subscriptions match.</p>}
      </section>

      {/* ------------------------------------------------ audit */}
      <section aria-labelledby="audH" className="card">
        <h2 id="audH" className="text-lg font-bold">Change log</h2>
        {au.isPending ? <Spinner /> : au.isError ? <ErrorState error={au.error} /> : au.data.entries.length ? (
          <ul className="mt-2 divide-y text-sm">
            {au.data.entries.map((e) => (
              <li key={e.id} className="py-2">
                <p><strong>{ACTION_LABEL[e.action] || e.action}</strong>{e.audience && e.audience !== 'user' ? ` · ${e.audience}` : ''} by {e.admin || 'unknown'} <span className="text-slate-500">· {date(e.createdAt, true)}</span></p>
                {e.note && <p className="text-slate-600">{e.note}</p>}
              </li>
            ))}
          </ul>
        ) : <p className="mt-2 text-sm text-slate-500">No changes yet.</p>}
        <button type="button" onClick={() => void qc.invalidateQueries({ queryKey: ['chief', 'subs-audit'] })} className="mt-2 text-sm font-semibold text-amber-700 underline">Refresh</button>
      </section>
    </div>
  );
}
