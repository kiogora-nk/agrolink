import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { ErrorState, Picture, Spinner } from '../../components/ui';
import { useMe } from '../../hooks/data';
import { useAction } from '../../hooks/useAction';
import { useSeo } from '../../hooks/useSeo';
import { api, newToken } from '../../services/api';
import { num } from '../../utils/format';

type Item = { id: number; name: string; price: number; stock: number; image: string; category: string };
type Line = { name: string; price: number; qty: number; stock: number };
const money = (n: number) => `KES ${num(n)}`;

export default function Till() {
  useSeo('Point of Sale', { noindex: true });
  const { user } = useMe();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');
  const [category, setCategory] = useState('');
  const [cart, setCart] = useState<Record<number, Line>>({});
  const [method, setMethod] = useState<'cash' | 'mpesa'>('cash');
  const [customer, setCustomer] = useState({ customerName: '', customerPhone: '', notes: '' });
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState(newToken);

  const q = useQuery({
    queryKey: ['pos', 'catalogue', term, category],
    queryFn: () => api<{ products: Item[]; categories: string[]; truncated: boolean }>(`/api/pos/catalogue?${new URLSearchParams({ search: term, category })}`),
    placeholderData: keepPreviousData,
  });
  const ids = Object.keys(cart).map(Number);
  const count = ids.reduce((a, id) => a + cart[id].qty, 0);
  const total = ids.reduce((a, id) => a + cart[id].qty * cart[id].price, 0);

  const add = (p: Item) =>
    setCart((c) => {
      const line = c[p.id] ?? { name: p.name, price: p.price, qty: 0, stock: p.stock };
      if (line.qty >= line.stock) return c;
      return { ...c, [p.id]: { ...line, qty: line.qty + 1 } };
    });
  const step = (id: number, d: number) =>
    setCart((c) => {
      const line = c[id];
      if (!line) return c;
      const next = line.qty + d;
      if (next < 1 || next > line.stock) return c;
      return { ...c, [id]: { ...line, qty: next } };
    });
  const remove = (id: number) => setCart(({ [id]: _, ...rest }) => rest);

  const checkout = useAction(
    () => api<{ message: string; sale: { id: number } }>('/api/pos/checkout', {
      body: { idempotencyKey: token, paymentMethod: method, cart: ids.map((id) => ({ id, qty: cart[id].qty })), ...customer },
    }),
    {
      invalidate: [['pos']],
      onSuccess: (r) => {
        setCart({});
        setToken(newToken());
        navigate(`/pos/sale/${r.sale.id}/receipt`);
      },
    },
  );
  const submitSearch = (e: FormEvent) => {
    e.preventDefault();
    setTerm(search.trim());
  };

  return (
    <div className="pb-24 lg:pb-0">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Point of Sale</h1>
          <p className="text-sm text-slate-600">Till open for {user?.username}</p>
        </div>
        <div className="flex gap-2">
          <Link to="/pos/sales" className="btn-outline">Sales history</Link>
          {user?.can.managePos && <Link to="/pos/summary" className="btn-outline">Daily summary</Link>}
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <form onSubmit={submitSearch} className="mb-3 flex gap-2" role="search">
            <label htmlFor="posSearch" className="sr-only">Search products</label>
            <input id="posSearch" type="search" value={search} onChange={(e) => setSearch(e.target.value)} enterKeyHint="search" autoComplete="off" placeholder="Search by product name or category" className="input mt-0 flex-1 py-2.5" />
            <button type="submit" className="btn-dark px-5">Find</button>
          </form>
          {(q.data?.categories.length ?? 0) > 0 && (
            <div className="-mx-4 mb-4 overflow-x-auto px-4">
              <div className="flex w-max gap-2">
                {['', ...q.data!.categories].map((c) => (
                  <button key={c || 'all'} type="button" onClick={() => setCategory(c)} className={`rounded-full px-4 py-2 text-sm font-semibold ${category === c ? 'bg-amber-600 text-white' : 'bg-white text-slate-700 shadow-sm'}`}>
                    {c || 'All'}
                  </button>
                ))}
              </div>
            </div>
          )}
          {q.isPending ? <Spinner /> : q.isError && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.data!.products.length ? (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
                {q.data!.products.map((p) => {
                  const inCart = cart[p.id]?.qty ?? 0;
                  const out = p.stock <= 0;
                  return (
                    <button key={p.id} type="button" onClick={() => add(p)} disabled={out || inCart >= p.stock} aria-label={`Add ${p.name}`}
                      className="relative overflow-hidden rounded-lg bg-white text-left shadow-sm transition hover:ring-2 hover:ring-amber-400 disabled:opacity-50">
                      {inCart > 0 && <span className="absolute right-2 top-2 z-10 rounded-full bg-amber-600 px-2 py-0.5 text-xs font-bold text-white">{inCart}</span>}
                      <div className="aspect-[4/3] bg-slate-100"><Picture value={p.image} alt="" sizes="(min-width: 1280px) 22vw, (min-width: 640px) 30vw, 45vw" /></div>
                      <div className="p-2.5">
                        <p className="line-clamp-2 text-sm font-semibold text-slate-900">{p.name}</p>
                        <p className="text-sm font-bold text-amber-700">{money(p.price)}</p>
                        <p className={`text-xs ${out ? 'text-red-600' : 'text-slate-500'}`}>{out ? 'Out of stock' : `${p.stock} in stock`}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
              {q.data!.truncated && <p className="mt-3 text-sm text-slate-500">Showing the first {q.data!.products.length} matches. Search or pick a category to narrow it down.</p>}
            </>
          ) : (
            <div className="rounded bg-white p-6 text-center text-slate-600">
              <p>No products match that search.</p>
              <button type="button" onClick={() => { setSearch(''); setTerm(''); setCategory(''); }} className="mt-2 font-semibold text-amber-700 underline">Show everything</button>
            </div>
          )}
        </div>

        <aside className="fixed inset-x-0 bottom-0 z-40 rounded-t-2xl border-t-2 border-amber-400 bg-white shadow-2xl lg:sticky lg:top-4 lg:h-fit lg:rounded-xl lg:border lg:border-slate-200 lg:shadow-sm" aria-label="Current sale">
          <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center justify-between px-4 py-3 lg:hidden">
            <span className="font-bold">Current sale <span className="ml-1 rounded-full bg-amber-600 px-2 py-0.5 text-xs text-white">{count}</span></span>
            <span className="font-bold tabular-nums">{money(total)} <span aria-hidden="true">{open ? '▾' : '▴'}</span></span>
          </button>
          <div className={`${open ? 'block' : 'hidden'} max-h-[70vh] overflow-y-auto px-4 pb-4 lg:block lg:max-h-none lg:pt-4`}>
            <h2 className="hidden text-lg font-bold lg:block">Current sale</h2>
            {ids.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">No items yet.<br />Tap a product to add it.</p>
            ) : (
              <ul className="divide-y">
                {ids.map((id) => {
                  const l = cart[id];
                  return (
                    <li key={id} className="flex items-center gap-2 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">{l.name}</p>
                        <p className="text-xs text-slate-500">{money(l.price)} each</p>
                      </div>
                      <div className="flex items-center gap-1">
                        <button type="button" onClick={() => step(id, -1)} disabled={l.qty <= 1} aria-label={`One less ${l.name}`} className="h-9 w-9 rounded-md border border-slate-300 font-bold disabled:opacity-40">−</button>
                        <span className="w-7 text-center text-sm font-bold tabular-nums">{l.qty}</span>
                        <button type="button" onClick={() => step(id, 1)} disabled={l.qty >= l.stock} aria-label={`One more ${l.name}`} className="h-9 w-9 rounded-md border border-slate-300 font-bold disabled:opacity-40">+</button>
                      </div>
                      <span className="w-20 text-right text-sm font-bold tabular-nums">{money(l.qty * l.price)}</span>
                      <button type="button" onClick={() => remove(id)} aria-label={`Remove ${l.name} from the sale`} className="rounded p-1.5 text-lg text-slate-400 hover:bg-red-50 hover:text-red-600">×</button>
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="mt-3 flex justify-between border-t pt-3 text-lg font-bold"><span>Total</span><span className="tabular-nums">{money(total)}</span></div>
            <fieldset className="mt-3">
              <legend className="text-sm font-semibold">Payment method</legend>
              <div className="mt-1 grid grid-cols-2 gap-2">
                {(['cash', 'mpesa'] as const).map((m) => (
                  <label key={m} className={`flex cursor-pointer items-center justify-center gap-2 rounded border-2 py-2.5 font-semibold ${method === m ? 'border-amber-600 bg-amber-50' : 'border-slate-200'}`}>
                    <input type="radio" name="pm" value={m} checked={method === m} onChange={() => setMethod(m)} className="sr-only" />
                    {m === 'cash' ? 'Cash' : 'M-Pesa'}
                  </label>
                ))}
              </div>
              {method === 'mpesa' && <p className="mt-1 text-xs text-slate-500">M-Pesa sales are saved as <strong>pending</strong> until an administrator confirms the transaction code.</p>}
            </fieldset>
            <details className="mt-3">
              <summary className="cursor-pointer text-sm font-semibold">Customer details (optional)</summary>
              <div className="mt-2 space-y-2">
                <input maxLength={120} placeholder="Customer name" aria-label="Customer name" value={customer.customerName} onChange={(e) => setCustomer((c) => ({ ...c, customerName: e.target.value }))} className="input" />
                <input type="tel" maxLength={20} placeholder="Phone number" aria-label="Customer phone" value={customer.customerPhone} onChange={(e) => setCustomer((c) => ({ ...c, customerPhone: e.target.value }))} className="input" />
                <input maxLength={500} placeholder="Note" aria-label="Note" value={customer.notes} onChange={(e) => setCustomer((c) => ({ ...c, notes: e.target.value }))} className="input" />
              </div>
            </details>
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={() => ids.length && window.confirm('Clear the current sale?') && setCart({})} className="btn-outline">Clear</button>
              <button type="button" onClick={() => checkout.run()} disabled={!ids.length || checkout.isPending} className="btn-primary flex-1 py-3 text-base">
                {checkout.isPending ? 'Saving…' : 'Complete sale'}
              </button>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
