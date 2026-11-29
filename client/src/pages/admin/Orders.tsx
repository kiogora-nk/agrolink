import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { AdminNav } from '../../components/AdminNav';
import { OrderStatusControl } from '../../components/OrderStatusControl';
import { Empty, ErrorState, PageHeader, Pagination, Spinner, StatusBadge } from '../../components/ui';
import { useSeo } from '../../hooks/useSeo';
import { api } from '../../services/api';
import type { Order } from '../../types';
import { date, kes, smsLink, telLink, waLink } from '../../utils/format';

type Data = { orders: Order[]; counts: Record<string, number>; page: number; pages: number; total: number };

function OrderCard({ o }: { o: Order }) {
  const [open, setOpen] = useState(false);
  const phone = o.deliveryPhone || o.user?.phone || '';
  const ref = o.receiptNumber || String(o.id);
  const wa = waLink(phone, `Hello ${o.user?.username || 'there'}, this is BioFarm Fruits about your order ${ref} (${o.productName}). When would be a good time to deliver?`);
  const mailSubject = encodeURIComponent(`Your order ${ref}`);
  return (
    <div className="card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-sm font-semibold">{ref}</p>
          <p className="font-semibold">{o.user?.username || 'User'} <span className="font-normal text-slate-500">{phone || '-'}</span></p>
          {o.user?.email && <a href={`mailto:${o.user.email}`} className="text-sm text-amber-700">{o.user.email}</a>}
          <p className="text-sm text-slate-700">{o.productName} &times; {o.quantity} &mdash; {kes(o.totalPrice, 2)}</p>
          <p className="text-sm text-slate-500">{o.deliveryAddress || 'No delivery address'}</p>
          <p className="text-xs text-slate-400">Placed {date(o.createdAt, true)}</p>
        </div>
        <StatusBadge status={o.status} />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <OrderStatusControl order={o} />
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="text-sm font-semibold text-slate-700 underline">{open ? 'Hide details' : 'Details'}</button>
        <Link to={`/order/${o.id}/receipt`} className="text-sm font-semibold text-amber-700">Receipt</Link>
      </div>
      {open && (
        <div className="mt-4 grid gap-4 rounded bg-slate-50 p-4 text-sm sm:grid-cols-2">
          <dl className="space-y-1">
            <dt className="font-semibold text-slate-500">Customer</dt><dd>{o.user?.username || 'User'}</dd>
            <dt className="font-semibold text-slate-500">Account phone</dt><dd>{o.user?.phone || '-'}</dd>
            <dt className="font-semibold text-slate-500">Delivery phone</dt><dd>{o.deliveryPhone || '-'}</dd>
            <dt className="font-semibold text-slate-500">Location</dt><dd>{o.user?.location || '-'}</dd>
          </dl>
          <dl className="space-y-1">
            <dt className="font-semibold text-slate-500">Address</dt><dd>{o.deliveryAddress || 'Not provided'}</dd>
            <dt className="font-semibold text-slate-500">Notes</dt><dd className="whitespace-pre-line">{o.notes || '-'}</dd>
          </dl>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            {wa && <a href={wa} target="_blank" rel="noopener" className="btn bg-green-600 px-3 py-1.5 text-white">WhatsApp customer</a>}
            {telLink(phone) && <a href={telLink(phone)} className="btn-outline px-3 py-1.5">Call</a>}
            {smsLink(phone) && <a href={smsLink(phone, `Hello, this is BioFarm Fruits about your order ${ref}.`)} className="btn-outline px-3 py-1.5">SMS</a>}
            {o.user?.email && <a href={`mailto:${o.user.email}?subject=${mailSubject}`} className="btn-outline px-3 py-1.5">Email customer</a>}
            {o.user && <Link to={`/admin/users/${o.user.id}/message`} className="btn-outline px-3 py-1.5">Message in app</Link>}
          </div>
        </div>
      )}
    </div>
  );
}

export default function AdminOrders() {
  useSeo('Order Management', { noindex: true });
  const [params, setParams] = useSearchParams();
  const status = params.get('status') || 'all';
  const search = params.get('q') || '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const [term, setTerm] = useState(search);
  useEffect(() => setTerm(search), [search]);
  const q = useQuery({
    queryKey: ['admin', 'orders', status, search, page],
    queryFn: () => api<Data>(`/api/admin/orders?${new URLSearchParams({ status, q: search, page: String(page) })}`),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
  const go = (next: Record<string, string>) => {
    const p = new URLSearchParams({ status, q: search, ...next });
    for (const [k, v] of [...p.entries()]) if (!v || (k === 'status' && v === 'all') || (k === 'page' && v === '1')) p.delete(k);
    setParams(p);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    go({ q: term.trim(), page: '1' });
  };
  return (
    <div>
      <AdminNav />
      <PageHeader title="Order Management" subtitle="Process customer orders and update their status." />
      <form onSubmit={submit} className="mb-4 flex gap-2" role="search">
        <input type="search" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search receipt, customer, phone or product..." aria-label="Search orders" className="input mt-0 flex-1" />
        <button type="submit" className="btn-primary">Search</button>
        {search && <button type="button" onClick={() => go({ q: '', page: '1' })} className="btn-outline">Clear</button>}
      </form>
      <div className="mb-4 flex flex-wrap gap-2">
        {['all', 'pending', 'confirmed', 'delivered', 'cancelled'].map((s) => (
          <button key={s} type="button" onClick={() => go({ status: s, page: '1' })} className={`rounded-full px-3 py-1.5 text-sm font-semibold ${status === s ? 'bg-amber-600 text-white' : 'bg-white text-slate-700 shadow-sm'}`}>
            {s[0].toUpperCase() + s.slice(1)} ({q.data?.counts[s] ?? 0})
          </button>
        ))}
      </div>
      {q.isPending ? <Spinner /> : q.isError && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.data!.orders.length ? (
        <>
          <div className={`space-y-3 ${q.isPlaceholderData ? 'opacity-60' : ''}`}>{q.data!.orders.map((o) => <OrderCard key={`${o.id}-${o.status}`} o={o} />)}</div>
          <Pagination page={q.data!.page} pages={q.data!.pages} onPage={(p) => go({ page: String(p) })} label="Order pages" />
        </>
      ) : (
        <Empty>{search ? 'No orders match your search.' : 'No orders found.'}</Empty>
      )}
    </div>
  );
}
