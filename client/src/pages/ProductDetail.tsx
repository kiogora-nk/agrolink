import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router';
import { z } from 'zod';
import { ErrorState, FieldError, Picture, Skeleton, Stars, VerifiedBadge } from '../components/ui';
import { useMe } from '../hooks/data';
import { useAction } from '../hooks/useAction';
import { useSeo } from '../hooks/useSeo';
import { api, newToken } from '../services/api';
import type { Product, Review } from '../types';
import { date, kes } from '../utils/format';
import { rememberViewed } from '../utils/recent';

type Detail = {
  product: Product;
  reviews: Review[];
  avgRating: number;
  reviewCount: number;
  related: Array<{ id: number; name: string; price: number; image: string }>;
  myReview: { rating: number; comment: string } | null;
  relatedBasis?: 'purchases' | 'similar';
};

function OrderForm({ product, defaultPhone }: { product: Product; defaultPhone: string }) {
  const navigate = useNavigate();
  // One token per page view: a double tap or retry cannot create two orders.
  const [token, setToken] = useState(newToken);
  const schema = useMemo(
    () =>
      z.object({
        quantity: z.coerce.number().int('Whole units only.').min(1, 'Please order at least 1 unit.').max(product.stock, `Only ${product.stock} units available.`),
        deliveryAddress: z.string().trim().min(1, 'Please provide a delivery address so we can deliver your order.').max(500),
        deliveryPhone: z.string().trim().min(1, 'Please provide a delivery phone number so we can reach you about your order.').max(20),
        notes: z.string().max(2000).optional(),
      }),
    [product.stock],
  );
  type Values = z.input<typeof schema>;
  const { register, handleSubmit, formState: { errors } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { quantity: 1, deliveryAddress: '', deliveryPhone: defaultPhone, notes: '' },
  });
  const order = useAction(
    (v: Values) => api<{ message: string; order: { id: number } }>('/api/orders', { body: { ...v, productId: product.id, idempotencyKey: token } }),
    {
      invalidate: [['products'], ['product', String(product.id)], ['home'], ['orders'], ['dashboard']],
      onSuccess: () => navigate('/my-orders'),
    },
  );
  useEffect(() => {
    // A rejected order (e.g. stock changed) may be retried with a fresh token.
    if (order.isError) setToken(newToken());
  }, [order.isError]);

  return (
    <div className="mt-6 rounded border border-slate-200 p-4">
      <h2 className="font-bold">Order Now</h2>
      <form onSubmit={handleSubmit((v) => order.run(v))} className="mt-4 space-y-3" noValidate>
        <div>
          <label htmlFor="qty" className="label">Quantity</label>
          <input id="qty" type="number" inputMode="numeric" min={1} max={product.stock} className="input w-28" {...register('quantity')} />
          <FieldError message={errors.quantity?.message} />
        </div>
        <div>
          <label htmlFor="addr" className="label">Delivery Address <span className="text-red-600">*</span></label>
          <input id="addr" className="input" placeholder="e.g. Plot 12, Kangemi Road, Nairobi" autoComplete="street-address" {...register('deliveryAddress')} />
          <FieldError message={errors.deliveryAddress?.message} />
        </div>
        <div>
          <label htmlFor="phone" className="label">Delivery Phone <span className="text-red-600">*</span></label>
          <input id="phone" type="tel" className="input" placeholder="e.g. 0712 345 678" autoComplete="tel" {...register('deliveryPhone')} />
          <p className="mt-1 text-xs text-slate-500">We use this number to contact you and arrange delivery.</p>
          <FieldError message={errors.deliveryPhone?.message} />
        </div>
        <div>
          <label htmlFor="notes" className="label">Notes (Optional)</label>
          <textarea id="notes" rows={2} className="input" {...register('notes')} />
        </div>
        <button type="submit" disabled={order.isPending} className="btn-primary w-full py-3 text-base font-bold">
          {order.isPending ? 'Placing order…' : 'Place Order'}
        </button>
      </form>
    </div>
  );
}

function ReviewForm({ productId, mine }: { productId: number; mine: Detail['myReview'] }) {
  const { register, handleSubmit } = useForm({ defaultValues: { rating: String(mine?.rating ?? 5), comment: mine?.comment ?? '' } });
  const save = useAction(
    (v: { rating: string; comment: string }) => api<{ message: string }>(`/api/products/${productId}/reviews`, { body: { rating: Number(v.rating), comment: v.comment } }),
    { invalidate: [['product', String(productId)], ['home']] },
  );
  return (
    <div className="mb-6 rounded bg-gray-50 p-4">
      <h3 className="mb-2 font-semibold">{mine ? 'Update your review' : 'Write a Review'}</h3>
      <form onSubmit={handleSubmit((v) => save.run(v))}>
        <div className="mb-3 flex items-center gap-4">
          <label htmlFor="rating" className="font-medium">Rating:</label>
          <select id="rating" className="rounded border px-3 py-1" {...register('rating')}>
            <option value="5">5 - Excellent</option>
            <option value="4">4 - Good</option>
            <option value="3">3 - Average</option>
            <option value="2">2 - Poor</option>
            <option value="1">1 - Bad</option>
          </select>
        </div>
        <textarea rows={3} className="input" placeholder="Share your experience..." aria-label="Your review" {...register('comment')} />
        <button type="submit" disabled={save.isPending} className="btn-primary mt-2">
          {save.isPending ? 'Saving…' : 'Submit Review'}
        </button>
      </form>
    </div>
  );
}

export default function ProductDetail() {
  const { id = '' } = useParams();
  const { user } = useMe();
  const q = useQuery({ queryKey: ['product', id], queryFn: () => api<Detail>(`/api/products/${encodeURIComponent(id)}`) });
  const p = q.data?.product;
  useEffect(() => {
    if (p?.id) rememberViewed(p.id);
  }, [p?.id]);
  useSeo(p ? `${p.name}${p.category && !p.name.toLowerCase().includes(p.category.toLowerCase()) ? ` - ${p.category[0].toUpperCase()}${p.category.slice(1)}` : ''}` : 'Product', {
    description: p ? `${p.description || p.name} ${kes(p.price)} from BioFarm Fruits, Kenya.`.slice(0, 158) : undefined,
    noindex: q.isError,
  });

  if (q.isPending) {
    return (
      <section className="mx-auto max-w-5xl" aria-busy="true">
        <div className="grid gap-6 rounded bg-white p-5 shadow-sm md:grid-cols-[1fr_0.9fr]">
          <div className="aspect-[4/3] animate-pulse rounded bg-slate-200" />
          <div className="space-y-3">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-8 w-3/4" />
            <Skeleton className="h-8 w-1/3" />
            <Skeleton className="h-20 w-full" />
          </div>
        </div>
      </section>
    );
  }
  if (q.isError || !p) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data!;

  return (
    <section className="mx-auto max-w-5xl">
      <nav aria-label="Breadcrumb" className="mb-3 text-sm text-slate-500">
        <ol className="flex flex-wrap items-center gap-1">
          <li><Link to="/" className="hover:text-amber-700">Home</Link></li>
          <li aria-hidden="true">/</li>
          <li><Link to="/products" className="hover:text-amber-700">Products</Link></li>
          <li aria-hidden="true">/</li>
          <li aria-current="page" className="text-slate-700">{p.name}</li>
        </ol>
      </nav>
      <div className="grid gap-6 rounded bg-white p-5 shadow-sm md:grid-cols-[1fr_0.9fr]">
        <div className="aspect-[4/3] overflow-hidden rounded bg-slate-100">
          {p.image ? (
            <Picture value={p.image} alt={p.name} size="full" eager sizes="(min-width: 768px) 45vw, 92vw" width={960} height={720} />
          ) : (
            <div className="flex h-full items-center justify-center text-slate-400">{p.name}</div>
          )}
        </div>
        <div>
          <p className="eyebrow">{p.category || 'Produce'}</p>
          <h1 className="mt-1 text-3xl font-bold text-slate-900">{p.name}</h1>
          <p className="mt-3 text-3xl font-extrabold text-amber-800">{kes(p.price)}</p>
          <p className="mt-4 whitespace-pre-line text-slate-700">{p.description}</p>
          <p className="mt-3 text-sm text-slate-500">Organic: {p.organic ? 'Yes' : 'No'}</p>
          <p className="mt-1 text-sm text-slate-500">Stock: {p.stock} units</p>
          {p.farmer && (
            <>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded border border-slate-200 bg-slate-50 p-3">
                <div>
                  <p className="text-xs uppercase tracking-wide text-slate-500">Sold by</p>
                  <Link to={`/u/${encodeURIComponent(p.farmer.username)}`} className="font-semibold text-slate-900 hover:text-amber-700">{p.farmer.username}</Link>{' '}
                  <VerifiedBadge user={p.farmer} />
                </div>
                <Link to="/contact" className="rounded border border-amber-600 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-50">Ask about this product</Link>
              </div>
              <p className="mt-2 text-xs text-slate-500">All orders and questions are handled by our team — we connect you with the seller and arrange delivery.</p>
            </>
          )}
          {p.stock > 0 ? (
            user ? (
              <OrderForm product={p} defaultPhone={user.phone} />
            ) : (
              <Link to={`/login?next=${encodeURIComponent(`/product/${p.id}`)}`} className="btn-primary mt-6 px-6 py-3 text-base font-bold">Login to Order</Link>
            )
          ) : (
            <div className="mt-6 rounded border border-slate-200 bg-slate-50 p-4">
              <h2 className="font-bold">Out of Stock</h2>
              <p className="mt-1 text-sm text-slate-600">
                This product is currently unavailable. Please check back later, or{' '}
                <Link to="/contact" className="font-semibold text-amber-700 underline">ask us about availability</Link>.
              </p>
            </div>
          )}
        </div>
      </div>

      <div className="mt-8 rounded bg-white p-6 shadow">
        <h2 className="mb-4 text-xl font-bold">Customer Reviews</h2>
        <div className="mb-4 flex items-center gap-4">
          <div className="text-2xl font-bold text-amber-500">{d.avgRating.toFixed(1)}</div>
          <Stars rating={d.avgRating} className="inline-block h-5 w-5" />
          <div className="text-gray-500">({d.reviewCount} reviews)</div>
        </div>
        {user ? (
          <ReviewForm productId={p.id} mine={d.myReview} key={d.myReview ? 'edit' : 'new'} />
        ) : (
          <p className="mb-4 text-gray-600"><Link to={`/login?next=${encodeURIComponent(`/product/${p.id}`)}`} className="text-amber-700 underline">Login</Link> to write a review</p>
        )}
        <div className="space-y-4">
          {d.reviews.length ? (
            d.reviews.map((r) => (
              <div key={r.id} className="border-b pb-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold">{r.user?.username || 'Customer'}</span> <VerifiedBadge user={r.user} />
                    <div><Stars rating={r.rating} /></div>
                  </div>
                  <span className="text-sm text-gray-500">{date(r.createdAt)}</span>
                </div>
                {r.comment && <p className="mt-2 text-gray-700">{r.comment}</p>}
                {r.verifiedPurchase && <span className="text-xs text-green-600">Verified Purchase</span>}
              </div>
            ))
          ) : (
            <p className="text-gray-500">No reviews yet. Be the first to review!</p>
          )}
        </div>
      </div>

      {d.related.length > 0 && (
        <div className="mt-8">
          <h2 className="mb-4 text-xl font-bold">{d.relatedBasis === 'purchases' ? 'Customers Who Bought This Also Bought' : 'Related Products'}</h2>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {d.related.map((r) => (
              <Link key={r.id} to={`/product/${r.id}`} className="rounded bg-white p-3 shadow transition hover:shadow-lg">
                <div className="aspect-square overflow-hidden rounded bg-gray-100">
                  {r.image && <Picture value={r.image} alt={r.name} sizes="(min-width: 640px) 22vw, 45vw" />}
                </div>
                <p className="mt-2 font-semibold">{r.name}</p>
                <p className="text-sm text-amber-700">{kes(r.price)}</p>
              </Link>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
