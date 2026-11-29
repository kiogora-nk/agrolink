import { useQuery } from '@tanstack/react-query';
import { useMe } from '../hooks/data';
import { api } from '../services/api';
import type { Product } from '../types';
import { recentlyViewed } from '../utils/recent';
import { ProductCard } from './ProductCard';

/**
 * "Recommended for you": suggestions from what this visitor recently viewed
 * and (when signed in) what they ordered, ranked by what other customers
 * bought together. Falls back to popular products for a first-time visitor.
 * Renders nothing if there is nothing to suggest, and never blocks the page.
 */
export function Recommendations({
  exclude,
  limit = 4,
  title,
  eyebrow = 'Picked for you',
}: {
  exclude?: number;
  limit?: number;
  title?: string;
  eyebrow?: string;
}) {
  const { user } = useMe();
  const seen = recentlyViewed().filter((n) => n !== exclude);
  const qs = new URLSearchParams({ limit: String(limit) });
  if (seen.length) qs.set('seen', seen.join(','));
  if (exclude) qs.set('exclude', String(exclude));
  const q = useQuery({
    queryKey: ['recommendations', user?.id ?? 'guest', seen.join(','), exclude ?? 0, limit],
    queryFn: () => api<{ products: Product[]; personalised: boolean }>(`/api/recommendations?${qs}`),
    staleTime: 5 * 60_000,
    retry: 1,
  });
  if (!q.data?.products.length) return null;
  const heading = title || (q.data.personalised ? 'Recommended for You' : 'Popular Right Now');
  return (
    <section className="mt-10" aria-labelledby="recs-h">
      <div className="mb-5">
        <p className="eyebrow">{q.data.personalised ? eyebrow : 'Customers love'}</p>
        <h2 id="recs-h" className="text-2xl font-bold text-slate-900 md:text-3xl">{heading}</h2>
      </div>
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {q.data.products.map((p) => <ProductCard key={p.id} product={p} />)}
      </div>
    </section>
  );
}
