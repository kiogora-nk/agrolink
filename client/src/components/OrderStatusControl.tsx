import { useState } from 'react';
import { useConfirm } from '../context/ConfirmContext';
import { useAction } from '../hooks/useAction';
import { api } from '../services/api';
import type { Order } from '../types';

const STATUSES = ['pending', 'confirmed', 'delivered', 'cancelled'] as const;

/** Next-step buttons plus a full selector for corrections. */
export function OrderStatusControl({ order, compact = false }: { order: Order; compact?: boolean }) {
  const [status, setStatus] = useState<string>(order.status);
  const confirm = useConfirm();
  const update = useAction((s: string) => api<{ message: string }>(`/api/admin/orders/${order.id}/status`, { body: { status: s } }), {
    invalidate: [['admin']],
  });
  const btn = 'rounded px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60';
  return (
    <div className="flex flex-wrap items-center gap-2">
      {!compact && order.status === 'pending' && (
        <button type="button" disabled={update.isPending} onClick={() => update.run('confirmed')} className={`${btn} bg-blue-600 hover:bg-blue-700`}>Confirm order</button>
      )}
      {!compact && order.status === 'confirmed' && (
        <button type="button" disabled={update.isPending} onClick={() => update.run('delivered')} className={`${btn} bg-green-600 hover:bg-green-700`}>Mark delivered</button>
      )}
      {!compact && (order.status === 'pending' || order.status === 'confirmed') && (
        <button type="button" disabled={update.isPending} onClick={async () => { if (await confirm('Cancel this order?')) void update.run('cancelled'); }} className={`${btn} bg-red-600 hover:bg-red-700`}>Cancel</button>
      )}
      <form
        className="flex items-center gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          if (status !== order.status) update.run(status);
        }}
      >
        <label htmlFor={`st-${order.id}`} className="sr-only">Order status</label>
        <select id={`st-${order.id}`} value={status} onChange={(e) => setStatus(e.target.value)} className="rounded border border-slate-300 px-2 py-1 text-xs">
          {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <button type="submit" disabled={update.isPending || status === order.status} className="rounded bg-slate-800 px-2 py-1 text-xs font-semibold text-white disabled:opacity-50">Update</button>
      </form>
    </div>
  );
}
