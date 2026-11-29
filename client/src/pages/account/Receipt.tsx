import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { ErrorState, Spinner, StatusBadge } from '../../components/ui';
import { useSeo } from '../../hooks/useSeo';
import { api } from '../../services/api';
import type { Order } from '../../types';
import { date, num } from '../../utils/format';
import { PdfButton } from './MyOrders';

type Data = { order: Order; qr: string | null; company: { name: string; address: string; phone: string; email: string } };

export default function Receipt() {
  const { id = '' } = useParams();
  const q = useQuery({ queryKey: ['order', id], queryFn: () => api<Data>(`/api/orders/${encodeURIComponent(id)}`) });
  useSeo(q.data ? `Receipt ${q.data.order.receiptNumber}` : 'Receipt', { noindex: true });
  if (q.isPending) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const { order: o, qr, company } = q.data;
  return (
    <div className="mx-auto max-w-2xl">
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Receipt</h1>
        <div className="flex gap-2">
          <button type="button" onClick={() => window.print()} className="btn-outline px-3 py-1.5">Print</button>
          <PdfButton order={o} />
        </div>
      </div>
      <div className="rounded bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b pb-4">
          <div className="flex items-center gap-3">
            <img src="/logo.jpg" alt={`${company.name} logo`} className="h-14 w-auto" width="75" height="56" />
            <div>
              <h2 className="text-lg font-bold">{company.name}</h2>
              <p className="text-sm text-slate-600">{company.address}</p>
              <p className="text-sm text-slate-600">{company.phone}</p>
              <p className="text-sm text-slate-600">{company.email}</p>
            </div>
          </div>
          <div className="text-right">
            <p className="text-xs uppercase text-slate-500">Receipt No.</p>
            <p className="font-mono font-bold">{o.receiptNumber || o.id}</p>
            <p className="text-sm text-slate-600">{date(o.createdAt, true)}</p>
          </div>
        </div>
        <div className="grid gap-4 border-b py-4 sm:grid-cols-2">
          <div>
            <p className="text-xs uppercase text-slate-500">Billed To</p>
            <p className="font-semibold">{o.user?.username}</p>
            <p className="text-sm text-slate-600">{o.user?.email}</p>
            {o.deliveryPhone && <p className="text-sm text-slate-600">{o.deliveryPhone}</p>}
          </div>
          <div>
            <p className="text-xs uppercase text-slate-500">Delivery Address</p>
            <p className="text-sm">{o.deliveryAddress || 'Not provided'}</p>
            <p className="mt-2 text-xs uppercase text-slate-500">Status</p>
            <StatusBadge status={o.status} />
          </div>
        </div>
        <div className="overflow-x-auto py-4">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="border-b text-left text-slate-500">
                <th className="py-2">Item</th>
                <th className="py-2 text-right">Qty</th>
                <th className="py-2 text-right">Price</th>
                <th className="py-2 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="py-2">{o.productName}</td>
                <td className="py-2 text-right">{o.quantity}</td>
                <td className="py-2 text-right">KES {num(o.unitPrice)}</td>
                <td className="py-2 text-right">KES {num(o.totalPrice)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div className="flex justify-end border-t pt-4">
          <div className="flex gap-6 text-lg font-bold">
            <span>Total</span>
            <span>KES {num(o.totalPrice)}</span>
          </div>
        </div>
        {qr && (
          <div className="mt-6 flex flex-col items-center">
            <img src={qr} alt="Receipt QR code" className="h-32 w-32" width="128" height="128" />
            <p className="text-xs text-slate-500">Scan to check receipt details</p>
          </div>
        )}
        <p className="mt-4 text-center text-xs text-slate-400">This is a computer-generated receipt.</p>
      </div>
    </div>
  );
}
