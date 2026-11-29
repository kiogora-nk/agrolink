import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { IconSearch } from '../components/Icons';
import { ProductCard, ProductGridSkeleton } from '../components/ProductCard';
import { Empty, ErrorState, Pagination } from '../components/ui';
import { useSeo } from '../hooks/useSeo';
import { api } from '../services/api';
import type { Product } from '../types';
import { titleCase } from '../utils/format';

type ListData = { products: Product[]; page: number; pages: number; total: number; categories: string[] };

export default function Products() {
  const [params, setParams] = useSearchParams();
  const category = params.get('category') || 'all';
  const search = params.get('search') || '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const [term, setTerm] = useState(search);
  const [cat, setCat] = useState(category);
  useEffect(() => {
    setTerm(search);
    setCat(category);
  }, [search, category]);

  const qs = new URLSearchParams();
  if (category !== 'all') qs.set('category', category);
  if (search) qs.set('search', search);
  if (page > 1) qs.set('page', String(page));
  const q = useQuery({
    queryKey: ['products', category, search, page],
    queryFn: () => api<ListData>(`/api/products?${qs}`),
    placeholderData: keepPreviousData,
  });

  const pageSuffix = page > 1 ? ` (page ${page})` : '';
  useSeo(category !== 'all' ? `${titleCase(category)} for Sale${pageSuffix}` : `Shop Dragon Fruits, Avocado Seedlings & More${pageSuffix}`, {
    description:
      category !== 'all'
        ? `Buy ${category} from BioFarm Fruits in Kenya. See prices in KES and stock, then order online or on WhatsApp.`
        : 'Browse dragon fruits, avocado seedlings and other produce from BioFarm Fruits, Kenya, with prices in KES. Order online or on WhatsApp.',
    noindex: Boolean(search),
    canonicalQuery: (() => {
      const c = new URLSearchParams();
      if (category !== 'all') c.set('category', category);
      if (page > 1) c.set('page', String(page));
      return c.size ? `?${c}` : '';
    })(),
  });

  const apply = (next: { category?: string; search?: string; page?: number }) => {
    const p = new URLSearchParams();
    const c = next.category ?? category;
    const s = next.search ?? search;
    if (c && c !== 'all') p.set('category', c);
    if (s) p.set('search', s);
    if (next.page && next.page > 1) p.set('page', String(next.page));
    setParams(p);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    apply({ category: cat, search: term.trim() });
  };

  return (
    <section>
      <h1 className="mb-6 text-3xl font-bold">Our Products</h1>
      <form onSubmit={submit} className="mb-6 flex flex-col gap-3 sm:flex-row" role="search">
        <div className="relative flex-1">
          <input type="search" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search products..." aria-label="Search products" className="input mt-0 py-2.5 pr-10" />
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"><IconSearch /></span>
        </div>
        <select value={cat} onChange={(e) => { setCat(e.target.value); apply({ category: e.target.value, search: term.trim() }); }} aria-label="Category" className="input mt-0 py-2.5 sm:w-52">
          <option value="all">All categories</option>
          {(q.data?.categories ?? []).map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <button type="submit" className="btn-primary px-6 py-2.5">Search</button>
      </form>
      {search && (
        <p className="mb-4 text-sm text-slate-600">
          Showing results for "<span className="font-semibold text-slate-900">{search}</span>"
          <button type="button" onClick={() => apply({ search: '' })} className="ml-2 text-amber-700 underline">Clear</button>
        </p>
      )}

      {q.isPending ? (
        <ProductGridSkeleton count={8} />
      ) : q.isError && !q.data ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.data!.products.length ? (
        <div className={q.isPlaceholderData ? 'opacity-60 transition-opacity' : ''}>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {q.data!.products.map((p, i) => (
              <ProductCard key={p.id} product={p} showCategory descLength={150} eager={i < 2} sizes="(min-width: 1280px) 23vw, (min-width: 640px) 46vw, 92vw" />
            ))}
          </div>
          <p className="mt-6 text-center text-sm text-slate-600">
            Showing {q.data!.products.length} of {q.data!.total} product{q.data!.total === 1 ? '' : 's'}
          </p>
          <Pagination page={q.data!.page} pages={q.data!.pages} onPage={(p) => apply({ page: p })} label="Product pages" />
        </div>
      ) : (
        <Empty action={<Link to="/contact" className="btn-primary">Contact Us for Availability</Link>}>
          {search ? 'No products match your search.' : 'No products available at the moment.'}
        </Empty>
      )}
    </section>
  );
}
