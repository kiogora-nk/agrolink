import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { Empty, ErrorState, PageHeader, Pagination, Spinner, StatusBadge } from '../../components/ui';
import { useMe } from '../../hooks/data';
import { useSeo } from '../../hooks/useSeo';
import { api } from '../../services/api';
import type { Sale } from '../../types';
import { date, num } from '../../utils/format';

export default function Sales() {
  useSeo('Sales history', { noindex: true });
  const { user } = useMe();
  const [page, setPage] = useState(1);
  const q = useQuery({
    queryKey: ['pos', 'sales', page],
    queryFn: () => api<{ sales: Sale[]; page: number; pages: number; scope: string }>(`/api/pos/sales?page=${page}`),
    placeholderData: keepPreviousData,
  });
  return (
    <div>
      <PageHeader
        title="Sales history"
        subtitle={q.data?.scope === 'all' ? 'Every sale recorded at the till.' : 'Sales you have rung up.'}
        actions={<><Link to="/pos" className="btn-primary">Back to the till</Link>{user?.can.managePos && <Link to="/pos/summary" className="btn-outline">Daily summary</Link>}</>}
      />
      {q.isPending ? <Spinner /> : q.isError && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.data!.sales.length ? (
        <>
          <div className="space-y-3">
            {q.data!.sales.map((s) => (
              <Link key={s.id} to={`/pos/sale/${s.id}/receipt`} className="card flex flex-wrap items-center justify-between gap-3 p-4 transition hover:shadow-md">
                <div className="min-w-0">
                  <p className="font-mono font-semibold text-amber-700">{s.saleNumber}</p>
                  <p className="text-xs text-slate-500">{date(s.createdAt, true)} · {s.cashier || '—'} · {s.itemCount} item{s.itemCount === 1 ? '' : 's'}</p>
                  <p className="truncate text-sm text-slate-700">{s.items.map((i) => `${i.quantity}× ${i.productName}`).join(', ')}</p>
                </div>
                <div className="text-right">
                  <p className="font-bold tabular-nums">KES {num(s.total)}</p>
                  {s.status === 'voided' ? <StatusBadge status="voided" label="Voided" /> : (
                    <span className="flex gap-1">
                      <StatusBadge status={s.paymentStatus === 'confirmed' ? 'paid' : s.paymentStatus} label={s.paymentStatus === 'confirmed' ? 'Paid' : s.paymentStatus === 'pending' ? 'Pending' : 'Failed'} />
                      <StatusBadge status="completed" label={s.paymentMethod === 'cash' ? 'Cash' : 'M-Pesa'} />
                    </span>
                  )}
                </div>
              </Link>
            ))}
          </div>
          <Pagination page={q.data!.page} pages={q.data!.pages} onPage={setPage} label="Sales pagination" />
        </>
      ) : (
        <Empty>No sales yet. {q.data?.scope === 'all' ? 'Completed sales will appear here.' : 'Sales you complete will appear here.'}</Empty>
      )}
    </div>
  );
}
