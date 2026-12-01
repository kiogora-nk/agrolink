import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { ErrorState, Spinner } from '../../components/ui';
import { useMe } from '../../hooks/data';
import { useConfirm } from '../../context/ConfirmContext';
import { useAction } from '../../hooks/useAction';
import { useSeo } from '../../hooks/useSeo';
import { api } from '../../services/api';
import type { Sale } from '../../types';
import { date, num } from '../../utils/format';

type Data = { sale: Sale; company: { name: string; address: string; phone: string; email: string } };

export default function PosReceipt() {
  const { id = '' } = useParams();
  const { user } = useMe();
  const q = useQuery({ queryKey: ['pos', 'sale', id], queryFn: () => api<Data>(`/api/pos/sales/${encodeURIComponent(id)}`) });
  useSeo(q.data ? `Receipt ${q.data.sale.saleNumber}` : 'Receipt', { noindex: true });
  // null until the admin types: the code the cashier recorded is the starting value.
  const [code, setCode] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const confirm = useConfirm();
  const inv = { invalidate: [['pos']] };
  const pay = useAction((action: 'confirm' | 'fail') => api<{ message: string }>(`/api/pos/sales/${id}/payment`, { body: action === 'confirm' ? { action, paymentReference: code ?? q.data?.sale.paymentReference ?? '' } : { action } }), inv);
  const voidSale = useAction(() => api<{ message: string }>(`/api/pos/sales/${id}/void`, { body: { reason } }), { ...inv, confirm: 'Void this sale and return the stock?' });
  if (q.isPending) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const { sale: s, company: c } = q.data;
  const manager = user?.can.managePos && s.status !== 'voided';
  return (
    <div className="mx-auto max-w-md">
      <div className="no-print mb-4 flex flex-wrap gap-2">
        <Link to="/pos" className="btn-primary">&larr; Back to the till</Link>
        <button type="button" onClick={() => window.print()} className="btn-outline">Print receipt</button>
        <Link to="/pos/sales" className="btn-outline">Sales history</Link>
      </div>
      {s.status === 'voided' && (
        <div className="mb-4 rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800">
          This sale was voided {s.voidedAt ? date(s.voidedAt, true) : ''}{s.voidedBy ? ` by ${s.voidedBy}` : ''}. Stock was returned. Reason: {s.voidReason || 'not recorded'}.
        </div>
      )}
      <div className="rounded bg-white p-5 font-mono text-sm shadow-sm">
        <div className="text-center">
          <h1 className="text-lg font-bold">{c.name}</h1>
          <p>{c.address}</p>
          <p>Tel: {c.phone}</p>
          <p>{c.email}</p>
          <p className="mt-2 font-bold uppercase">Sales receipt</p>
        </div>
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-y py-2">
          <dt>Receipt no.</dt><dd className="text-right">{s.saleNumber}</dd>
          <dt>Date</dt><dd className="text-right">{date(s.createdAt, true)}</dd>
          <dt>Served by</dt><dd className="text-right">{s.cashier || '—'}</dd>
          <dt>Payment</dt><dd className="text-right">{s.paymentMethod === 'cash' ? 'Cash' : 'M-Pesa'} — {s.paymentStatus === 'confirmed' ? 'Paid' : s.paymentStatus === 'pending' ? 'Pending' : 'Failed'}</dd>
          {(s.customerName || s.customerPhone) && <><dt>Customer</dt><dd className="text-right">{s.customerName || '—'}{s.customerPhone ? ` · ${s.customerPhone}` : ''}</dd></>}
          {s.paymentReference && <><dt>M-Pesa code</dt><dd className="text-right">{s.paymentReference}{s.confirmedBy ? ` (by ${s.confirmedBy})` : ''}</dd></>}
        </dl>
        <table className="mt-2 w-full">
          <thead><tr className="text-left"><th>Item</th><th className="text-right">Qty</th><th className="text-right">Amount</th></tr></thead>
          <tbody>
            {s.items.map((i, n) => (
              <tr key={n}><td>{i.productName}<br /><span className="text-xs text-slate-500">@ {num(i.unitPrice)}</span></td><td className="text-right align-top">{i.quantity}</td><td className="text-right align-top">{num(i.lineTotal)}</td></tr>
            ))}
          </tbody>
        </table>
        <div className="mt-2 border-t pt-2">
          <div className="flex justify-between"><span>Subtotal</span><span>KES {num(s.subtotal)}</span></div>
          <div className="flex justify-between text-base font-bold"><span>Total</span><span>KES {num(s.total)}</span></div>
          {s.amountTendered != null && <div className="flex justify-between"><span>Cash received</span><span>KES {num(s.amountTendered)}</span></div>}
          {s.changeGiven != null && <div className="flex justify-between"><span>Change</span><span>KES {num(s.changeGiven)}</span></div>}
        </div>
        {s.notes && <p className="mt-2">Note: {s.notes}</p>}
        <p className="mt-3 text-center">Thank you for your business.</p>
      </div>

      {manager && s.paymentMethod === 'mpesa' && s.paymentStatus === 'pending' && (
        <form onSubmit={(e) => { e.preventDefault(); pay.run('confirm'); }} className="no-print card mt-4">
          <h2 className="font-bold">Confirm M-Pesa payment</h2>
          <p className="text-sm text-slate-600">Check the transaction code on the M-Pesa statement before confirming. The confirmation is recorded against your account.</p>
          <label htmlFor="pref" className="label mt-2">M-Pesa transaction code</label>
          <input id="pref" required maxLength={20} autoComplete="off" value={code ?? s.paymentReference} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="e.g. QK73HS92LM" className="input uppercase" />
          <div className="mt-3 flex gap-2">
            <button type="submit" disabled={pay.isPending || (code ?? s.paymentReference).length < 6} className="btn bg-green-600 text-white">Confirm payment</button>
            <button type="button" disabled={pay.isPending} onClick={async () => { if (await confirm('Mark this payment as failed?')) void pay.run('fail'); }} className="btn-danger">Mark failed</button>
          </div>
        </form>
      )}
      {s.paymentMethod === 'mpesa' && s.paymentStatus === 'failed' && <p className="no-print mt-4 text-sm text-red-700">This M-Pesa payment is marked <strong>failed</strong>.{s.confirmedBy ? ` Recorded by ${s.confirmedBy}.` : ''}</p>}
      {manager && (
        <form onSubmit={(e) => { e.preventDefault(); voidSale.run(); }} className="no-print card mt-4">
          <h2 className="font-bold">Void this sale</h2>
          <p className="text-sm text-slate-600">Voiding keeps the sale on record, returns the stock and marks it reversed. It does not delete anything.</p>
          <label htmlFor="vr" className="label mt-2">Reason for voiding</label>
          <input id="vr" required minLength={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (required)" className="input" />
          <button type="submit" disabled={voidSale.isPending || reason.trim().length < 3} className="btn-danger mt-3">Void sale</button>
        </form>
      )}
    </div>
  );
}
