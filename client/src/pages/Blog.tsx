import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Empty, ErrorState, Picture, Spinner } from '../components/ui';
import { useSeo } from '../hooks/useSeo';
import { api } from '../services/api';
import type { BlogCard } from '../types';
import { date, truncate } from '../utils/format';

export default function Blog() {
  useSeo('Farming Blog & News', { description: 'Practical guides and news on growing dragon fruit and avocado in Kenya, from the BioFarm Fruits team.' });
  const q = useQuery({ queryKey: ['blog'], queryFn: () => api<{ posts: BlogCard[] }>('/api/blog') });
  return (
    <section>
      <div className="mb-6">
        <p className="eyebrow">BioFarm Journal</p>
        <h1 className="text-3xl font-bold text-slate-900">Blog &amp; News</h1>
      </div>
      {q.isPending ? (
        <Spinner />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.data.posts.length ? (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {q.data.posts.map((p) => (
            <article key={p.id} className="flex flex-col overflow-hidden rounded bg-white shadow-sm">
              {p.image && (
                <Link to={`/blog/${encodeURIComponent(p.slug)}`} className="block aspect-[16/9] bg-slate-100" tabIndex={-1} aria-hidden="true">
                  <Picture value={p.image} alt={p.title} sizes="(min-width: 1024px) 31vw, (min-width: 640px) 46vw, 92vw" />
                </Link>
              )}
              <div className="flex flex-1 flex-col p-5">
                <p className="text-xs text-slate-500">{date(p.createdAt)}</p>
                <h2 className="mt-1 text-lg font-bold text-slate-900">
                  <Link to={`/blog/${encodeURIComponent(p.slug)}`} className="hover:text-amber-700">{p.title}</Link>
                </h2>
                <p className="mt-2 text-sm text-slate-600">{truncate(p.excerpt, 120)}</p>
                <Link to={`/blog/${encodeURIComponent(p.slug)}`} className="mt-auto pt-4 text-sm font-semibold text-amber-700 hover:underline">Read more</Link>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <Empty>No posts yet. Check back soon.</Empty>
      )}
    </section>
  );
}
