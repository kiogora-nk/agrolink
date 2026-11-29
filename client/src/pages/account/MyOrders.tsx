import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { Recommendations } from '../../components/Recommendations';
import { Empty, ErrorState, PageHeader, Spinner, StatusBadge } from '../../components/ui';
import { useToast } from '../../context/ToastContext';
import { useSeo } from '../../hooks/useSeo';
import { ApiError, api, download } from '../../services/api';
import type { Order } from '../../types';
import { date, kes } from '../../utils/format';

export function PdfButton({ order }: { order: Pick<Order, 'id' | 'receiptNumber'> }) {
  const { notify } = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      className="btn-outline px-3 py-1.5"
      onClick={async () => {
        setBusy(true);
        try {
          await download(`/api/orders/${order.id}/receipt.pdf`, `receipt_${order.receiptNumber || order.id}.pdf`);
        } catch (err) {
          notify(err instanceof ApiError ? err.message : 'The PDF could not be downloaded.', 'error');
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? 'Preparing…' : 'Download PDF'}
    </button>
  );
}

export default function MyOrders() {
  useSeo('My Orders', { noindex: true });
  const q = useQuery({ queryKey: ['orders', 'mine'], queryFn: () => api<{ orders: Order[] }>('/api/orders/mine') });
  return (
    <div>
      <PageHeader title="My Orders" />
      {q.isPending ? (
        <Spinner />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.data.orders.length ? (
        <div className="space-y-4">
          {q.data.orders.map((o) => (
            <div key={o.id} className="card flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-semibold">Order #{o.id}{o.receiptNumber && <span className="font-normal text-slate-500"> &middot; {o.receiptNumber}</span>}</p>
                <p className="text-sm text-slate-600">
                  {o.productId ? <Link to={`/product/${o.productId}`} className="text-amber-700 hover:underline">{o.productName}</Link> : o.productName} &middot; Quantity: {o.quantity}
                </p>
                <p className="font-bold text-amber-700">{kes(o.totalPrice)}</p>
                <p className="text-sm">Status: <StatusBadge status={o.status} /></p>
                <p className="text-xs text-slate-500">{date(o.createdAt, true)}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Link to={`/order/${o.id}/receipt`} className="btn-primary px-3 py-1.5">View Receipt</Link>
                <PdfButton order={o} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <Empty action={<Link to="/products" className="btn-primary">Shop now</Link>}>No orders yet.</Empty>
      )}
      {q.isSuccess && <Recommendations limit={4} title="You Might Also Like" eyebrow="Based on your orders" />}
    </div>
  );
}
