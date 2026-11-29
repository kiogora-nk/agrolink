import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { ProductCard, ProductGridSkeleton } from '../components/ProductCard';
import { Recommendations } from '../components/Recommendations';
import { SocialRow } from '../components/SocialRow';
import { ErrorState, Picture, Stars, VerifiedBadge } from '../components/ui';
import { useConfig } from '../hooks/data';
import { useSeo } from '../hooks/useSeo';
import { api } from '../services/api';
import type { Product, Review } from '../types';
import { telLink, truncate } from '../utils/format';

type HomeData = { products: Product[]; featured: Product[]; reviews: Review[]; heroTiles: Array<{ image: string; alt: string }> };

export default function Home() {
  const cfg = useConfig();
  const content = cfg.content;
  const q = useQuery({ queryKey: ['home'], queryFn: () => api<HomeData>('/api/home') });
  useSeo('Dragon Fruits & Avocado Seedlings in Kenya', {
    description: content.hero_subtitle
      ? `${content.hero_subtitle} Order online, by phone or on WhatsApp from ${cfg.company.name}, ${cfg.company.address}.`.slice(0, 158)
      : undefined,
  });
  const tiles = q.data?.heroTiles ?? [];
  // Odd tile counts would leave a gap; show pairs (2 or 4) only.
  const evenTiles = tiles.slice(0, tiles.length >= 4 ? 4 : tiles.length >= 2 ? 2 : 0);
  const showTiles = q.isPending || evenTiles.length > 0;

  return (
    <>
      <section className="overflow-hidden rounded bg-slate-900 text-white shadow-sm">
        {/* The tile area is reserved from the first paint (placeholder tiles
            while loading) so the photos arriving cannot shift the page. */}
        <div className={`grid gap-6 md:min-h-[520px] ${showTiles ? 'lg:grid-cols-[1.05fr_0.95fr]' : ''}`}>
          <div className="flex flex-col justify-center p-6 md:p-12">
            <p className="mb-3 text-sm font-semibold uppercase tracking-wide text-amber-300">{content.hero_tagline || 'Welcome to BioFarm Fruits'}</p>
            <h1 className="max-w-3xl text-4xl font-extrabold leading-tight md:text-6xl">{content.hero_title || 'Quality Dragon Fruits & Seedlings'}</h1>
            <p className="mt-5 max-w-2xl text-lg text-slate-200">{content.hero_subtitle}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/products" className="rounded bg-amber-400 px-6 py-3 font-bold text-slate-950 hover:bg-amber-300">Shop Now</Link>
              <Link to="/contact" className="rounded border border-white/40 px-6 py-3 font-bold text-white hover:bg-white/10">Contact Us</Link>
            </div>
          </div>
          {showTiles && (
            <div className="grid grid-cols-2 content-center gap-3 p-4 md:p-6">
              {(q.isPending ? Array.from({ length: 4 }, () => null) : evenTiles).map((t, i) => (
                <div key={t ? `${t.image}-${i}` : i} className={`aspect-[4/3] overflow-hidden rounded bg-slate-800 ${t ? '' : 'animate-pulse'}`}>
                  {t && <Picture value={t.image} alt={t.alt} sizes="(min-width: 1024px) 24vw, 48vw" eager={i < 2} />}
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {q.isError && !q.data && (
        <div className="mt-10">
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        </div>
      )}

      {(q.data?.featured.length ?? 0) > 0 && (
        <section className="mt-10" aria-labelledby="featured-h">
          <div className="mb-5">
            <p className="eyebrow">Featured</p>
            <h2 id="featured-h" className="text-3xl font-bold text-slate-900">Handpicked for You</h2>
          </div>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {q.data!.featured.map((p) => <ProductCard key={p.id} product={p} featured />)}
          </div>
        </section>
      )}

      <section className="mt-10" aria-labelledby="products-h">
        <div className="mb-5 flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="eyebrow">Our Products</p>
            <h2 id="products-h" className="text-3xl font-bold text-slate-900">Premium Fruits & Seedlings</h2>
          </div>
          <Link to="/products" className="text-sm font-bold text-amber-700 underline">View all products</Link>
        </div>
        {q.isPending ? (
          <ProductGridSkeleton />
        ) : q.data?.products.length ? (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {q.data.products.map((p) => <ProductCard key={p.id} product={p} />)}
          </div>
        ) : !q.isError ? (
          <div className="rounded bg-white p-8 text-center text-slate-600">Products coming soon!</div>
        ) : null}
      </section>

      {q.data && <Recommendations limit={4} />}

      {(q.data?.reviews.length ?? 0) > 0 && (
        <section className="mt-12" aria-labelledby="reviews-h">
          <div className="mb-5">
            <p className="eyebrow">Testimonials</p>
            <h2 id="reviews-h" className="text-3xl font-bold text-slate-900">What Our Customers Say</h2>
          </div>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {q.data!.reviews.map((r) => (
              <div key={r.id} className="rounded bg-white p-5 shadow-sm">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-slate-900">{r.user?.username || 'Customer'}</span>
                  <VerifiedBadge user={r.user} />
                </div>
                <div className="mt-1"><Stars rating={r.rating} /></div>
                {r.comment && <p className="mt-2 text-sm text-slate-600">{truncate(r.comment, 140)}</p>}
                {r.verifiedPurchase && <p className="mt-2 text-xs font-semibold text-emerald-700">Verified Purchase</p>}
                {r.product && (
                  <p className="mt-3 text-xs text-slate-500">
                    on <Link to={`/product/${r.product.id}`} className="text-amber-700 hover:underline">{r.product.name}</Link>
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="mt-12 rounded bg-slate-800 p-6 text-white md:p-10">
        <div className="grid gap-6 md:grid-cols-[1fr_0.8fr] md:items-center">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wide text-amber-300">Get In Touch</p>
            <h2 className="mt-2 text-3xl font-bold">Need Farming Training or Products?</h2>
            <p className="mt-3 text-slate-200">{content.contact_note}</p>
          </div>
          <div className="flex flex-col items-start gap-4">
            <a href={telLink(cfg.company.phone)} className="rounded bg-white/10 px-6 py-3 text-center text-sm font-semibold transition hover:bg-white/20">Call Us</a>
            <SocialRow />
          </div>
        </div>
      </section>
    </>
  );
}
