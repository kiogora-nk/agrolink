import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { ErrorState, Spinner } from '../../components/ui';
import { useSeo } from '../../hooks/useSeo';
import { api } from '../../services/api';
import { num } from '../../utils/format';

type T = { count: number; value: number };
type Data = {
  day: string; completed: T; paid: T; pending: T; failed: T; voided: T;
  byMethod: Array<{ method: string; count: number; value: number }>;
  byCashier: Array<{ username: string; count: number; value: number }>;
  bestSellers: Array<{ name: string; units: number; value: number }>;
};

function Table({ head, rows, empty }: { head: string[]; rows: Array<Array<string | number>>; empty: string }) {
  if (!rows.length) return <p className="text-sm text-slate-500">{empty}</p>;
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead><tr>{head.map((h, i) => <th key={h} className={i ? 'text-right' : ''}>{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={j ? 'text-right tabular-nums' : ''}>{c}</td>)}</tr>)}
        </tbody>
      </table>
    </div>
  );
}

export default function Summary() {
  useSeo('Daily sales summary', { noindex: true });
  // Kenya time (UTC+3): the same "today" the server uses.
  const today = () => new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10);
  const [day, setDay] = useState(today);
  const q = useQuery({ queryKey: ['pos', 'summary', day], queryFn: () => api<Data>(`/api/pos/summary?date=${day}`) });
  const d = q.data;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Daily summary</h1>
          <p className="text-sm text-slate-600">{day} · Kenya time</p>
        </div>
        <div className="flex items-end gap-2">
          <div>
            <label htmlFor="summaryDate" className="label">Date</label>
            <input id="summaryDate" type="date" value={day} max={today()} onChange={(e) => e.target.value && setDay(e.target.value)} className="input" />
          </div>
          <Link to="/pos" className="btn-outline">Till</Link>
        </div>
      </div>
      {q.isPending ? <Spinner /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : d && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <div className="card p-4"><p className="text-xs uppercase text-slate-500">Sales</p><p className="text-2xl font-bold">{d.completed.count}</p><p className="text-xs text-slate-500">completed</p></div>
            <div className="card p-4"><p className="text-xs uppercase text-slate-500">Value</p><p className="text-2xl font-bold">{num(d.completed.value, 0)}</p><p className="text-xs text-slate-500">KES, all completed</p></div>
            <div className="card p-4"><p className="text-xs uppercase text-slate-500">Confirmed</p><p className="text-2xl font-bold text-green-700">{num(d.paid.value, 0)}</p><p className="text-xs text-slate-500">KES · {d.paid.count} sale{d.paid.count === 1 ? '' : 's'}</p></div>
            <div className="card p-4"><p className="text-xs uppercase text-slate-500">Pending</p><p className="text-2xl font-bold text-amber-700">{num(d.pending.value, 0)}</p><p className="text-xs text-slate-500">KES · {d.pending.count} awaiting</p></div>
          </div>
          <section><h2 className="mb-2 text-lg font-bold">By payment method</h2>
            <Table head={['Method', 'Sales', 'Value (KES)']} rows={d.byMethod.map((m) => [m.method === 'cash' ? 'Cash' : 'M-Pesa', m.count, num(m.value)])} empty="No completed sales on this day." /></section>
          <section><h2 className="mb-2 text-lg font-bold">Best sellers</h2>
            <Table head={['Product', 'Units', 'Value (KES)']} rows={d.bestSellers.map((b) => [b.name, b.units, num(b.value)])} empty="Nothing sold on this day." /></section>
          <section><h2 className="mb-2 text-lg font-bold">By cashier</h2>
            <Table head={['Cashier', 'Sales', 'Value (KES)']} rows={d.byCashier.map((c) => [c.username, c.count, num(c.value)])} empty="No sales rung up on this day." /></section>
          <section className="card">
            <h2 className="mb-2 text-lg font-bold">Not counted as takings</h2>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt>Pending payments</dt><dd className="text-right">{d.pending.count} · KES {num(d.pending.value)}</dd>
              <dt>Failed payments</dt><dd className="text-right">{d.failed.count} · KES {num(d.failed.value)}</dd>
              <dt>Voided sales</dt><dd className="text-right">{d.voided.count} · KES {num(d.voided.value)}</dd>
            </dl>
            <p className="mt-2 text-xs text-slate-500">Pending and failed amounts are shown separately so they are never mistaken for money taken.</p>
          </section>
        </>
      )}
    </div>
  );
}
