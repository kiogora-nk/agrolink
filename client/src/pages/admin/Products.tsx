import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { AdminNav } from '../../components/AdminNav';
import { Empty, ErrorState, PageHeader, Picture, Spinner, StatusBadge } from '../../components/ui';
import { useAction } from '../../hooks/useAction';
import { useSeo } from '../../hooks/useSeo';
import { api } from '../../services/api';
import type { Product } from '../../types';
import { kes, truncate } from '../../utils/format';

function ProductRow({ p }: { p: Product }) {
  const inv = { invalidate: [['admin'], ['products'], ['home'], ['product']] };
  const approve = useAction(() => api<{ message: string }>(`/api/admin/products/${p.id}/approve`, { method: 'POST' }), inv);
  const reject = useAction(() => api<{ message: string }>(`/api/admin/products/${p.id}/reject`, { method: 'POST' }), inv);
  const remove = useAction(() => api<{ message: string }>(`/api/admin/products/${p.id}`, { method: 'DELETE' }), { ...inv, confirm: `Delete "${p.name}"? This cannot be undone.` });
  const busy = approve.isPending || reject.isPending || remove.isPending;
  return (
    <article className="card flex flex-col gap-4 p-4 sm:flex-row">
      <div className="h-28 w-full shrink-0 overflow-hidden rounded bg-slate-100 sm:w-36">
        {p.image ? <Picture value={p.image} alt={p.name} /> : <div className="flex h-full items-center justify-center text-sm text-slate-400">No image</div>}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-bold">{p.name}</h2>
          <StatusBadge status={p.status} />
          {p.featured && <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">Featured</span>}
        </div>
        <p className="text-sm text-slate-600">{p.category || 'Uncategorized'} - {kes(p.price)} · Stock {p.stock}{p.farmer ? ` · by ${p.farmer.username}` : ''}</p>
        <p className="mt-1 text-sm text-slate-700">{truncate(p.description, 160) || 'No description provided.'}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link to={`/admin/products/${p.id}/edit`} className="btn-outline px-3 py-1.5">Edit</Link>
          {p.status === 'approved' && <Link to={`/product/${p.id}`} className="btn-outline px-3 py-1.5">View</Link>}
          {p.status !== 'approved' && <button type="button" disabled={busy} onClick={() => approve.run()} className="btn bg-green-600 px-3 py-1.5 text-white hover:bg-green-700">Approve</button>}
          {p.status !== 'rejected' && <button type="button" disabled={busy} onClick={() => reject.run()} className="btn bg-yellow-500 px-3 py-1.5 text-slate-900 hover:bg-yellow-400">Reject</button>}
          <button type="button" disabled={busy} onClick={() => remove.run()} className="btn-danger px-3 py-1.5">Delete</button>
        </div>
      </div>
    </article>
  );
}

export default function AdminProducts() {
  useSeo('Product Review Queue', { noindex: true });
  const [filter, setFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const q = useQuery({ queryKey: ['admin', 'products'], queryFn: () => api<{ products: Product[] }>('/api/admin/products') });
  const list = (q.data?.products ?? []).filter((p) => filter === 'all' || p.status === filter);
  const count = (s: string) => (q.data?.products ?? []).filter((p) => s === 'all' || p.status === s).length;
  return (
    <div>
      <AdminNav />
      <PageHeader title="Manage Products" subtitle="Create, edit and price listings; approve or reject farmer uploads." actions={<Link to="/admin/products/new" className="btn-primary">New Product</Link>} />
      <div className="mb-4 flex flex-wrap gap-2">
        {(['all', 'pending', 'approved', 'rejected'] as const).map((s) => (
          <button key={s} type="button" onClick={() => setFilter(s)} className={`rounded-full px-3 py-1.5 text-sm font-semibold ${filter === s ? 'bg-amber-600 text-white' : 'bg-white text-slate-700 shadow-sm'}`}>
            {s[0].toUpperCase() + s.slice(1)} ({count(s)})
          </button>
        ))}
      </div>
      {q.isPending ? <Spinner /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : list.length ? (
        <div className="space-y-3">{list.map((p) => <ProductRow key={p.id} p={p} />)}</div>
      ) : (
        <Empty action={<Link to="/admin/products/new" className="btn-primary">New Product</Link>}>No products here yet.</Empty>
      )}
    </div>
  );
}
