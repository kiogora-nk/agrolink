import { Link } from 'react-router';
import type { Product } from '../types';
import { kes, truncate } from '../utils/format';
import { Picture, VerifiedBadge } from './ui';

export function ProductCard({
  product,
  featured = false,
  showCategory = false,
  descLength = 80,
  sizes,
  eager = false,
}: {
  product: Product;
  featured?: boolean;
  showCategory?: boolean;
  descLength?: number;
  sizes?: string;
  eager?: boolean;
}) {
  return (
    <article className={`relative flex flex-col overflow-hidden rounded bg-white shadow-sm ${featured ? 'ring-2 ring-amber-400' : ''}`}>
      {featured && <span className="absolute left-3 top-3 z-10 rounded bg-amber-400 px-2 py-1 text-xs font-bold text-slate-950 shadow">Featured</span>}
      <Link to={`/product/${product.id}`} className="block aspect-[4/3] bg-slate-100" tabIndex={-1} aria-hidden="true">
        {product.image ? (
          <Picture value={product.image} alt={product.name} sizes={sizes} eager={eager} />
        ) : (
          <div className="flex h-full items-center justify-center px-3 text-center text-slate-400">{product.name}</div>
        )}
      </Link>
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-lg font-bold text-slate-900">
            <Link to={`/product/${product.id}`} className="hover:text-amber-700">
              {product.name}
            </Link>
          </h3>
          {showCategory && product.category && (
            <span className="shrink-0 rounded bg-amber-100 px-2 py-1 text-xs font-bold text-amber-800">{product.category}</span>
          )}
        </div>
        {product.farmer && (
          <Link to={`/u/${encodeURIComponent(product.farmer.username)}`} className="mt-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-amber-700">
            by {product.farmer.username} <VerifiedBadge user={product.farmer} />
          </Link>
        )}
        <p className="mt-1 text-sm text-slate-600">{truncate(product.description, descLength)}</p>
        <div className="mt-auto flex items-center justify-between pt-4">
          <p className="font-bold text-amber-700">{kes(product.price)}</p>
          <Link to={`/product/${product.id}`} className="rounded bg-amber-600 px-3 py-2 text-sm font-semibold text-white hover:bg-amber-700">
            {showCategory ? 'View Details' : 'View'}
          </Link>
        </div>
      </div>
    </article>
  );
}

export function ProductGridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="overflow-hidden rounded bg-white shadow-sm">
          <div className="aspect-[4/3] animate-pulse bg-slate-200" />
          <div className="space-y-2 p-4">
            <div className="h-5 w-2/3 animate-pulse rounded bg-slate-200" />
            <div className="h-10 w-full animate-pulse rounded bg-slate-100" />
            <div className="flex justify-between pt-2"><div className="h-5 w-1/3 animate-pulse rounded bg-slate-200" /><div className="h-9 w-16 animate-pulse rounded bg-slate-200" /></div>
          </div>
        </div>
      ))}
    </div>
  );
}
