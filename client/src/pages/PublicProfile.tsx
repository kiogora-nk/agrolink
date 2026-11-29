import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { Avatar, ErrorState, Picture, Spinner, Stars, VerifiedBadge } from '../components/ui';
import { useMe } from '../hooks/data';
import { useSeo } from '../hooks/useSeo';
import { api } from '../services/api';
import type { Review, UserRef } from '../types';
import { date, kes, monthYear } from '../utils/format';

type Profile = {
  user: UserRef & { bio: string; createdAt: string };
  products: Array<{ id: number; name: string; price: number; image: string }>;
  reviews: Review[];
};

export default function PublicProfile() {
  const { username = '' } = useParams();
  const { user: me } = useMe();
  const q = useQuery({ queryKey: ['profile', username], queryFn: () => api<Profile>(`/api/users/${encodeURIComponent(username)}`) });
  useSeo(username, { noindex: true });
  if (q.isPending) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const { user, products, reviews } = q.data;
  return (
    <section className="mx-auto max-w-5xl space-y-6">
      <div className="card flex flex-col gap-4 sm:flex-row sm:items-start">
        <Avatar user={user} size="h-20 w-20" />
        <div className="flex-1">
          <h1 className="text-2xl font-bold text-slate-900">
            {user.username} <VerifiedBadge user={user} />
          </h1>
          <p className="text-sm text-slate-500">
            Member since {monthYear(user.createdAt)} &middot; <span className="capitalize">{user.role.replace('_', ' ')}</span>
          </p>
          {user.batchNumber && (
            <p className="mt-2">
              <span className="rounded bg-slate-900 px-2 py-1 text-xs font-bold text-amber-300" title="Official BioFarm Fruits batch number">Batch No. {user.batchNumber}</span>
            </p>
          )}
          {user.location && <p className="mt-2 text-sm text-slate-600">{user.location}</p>}
          {me?.id === user.id && <Link to="/profile" className="mt-2 inline-block text-sm font-semibold text-amber-700 underline">Edit my profile</Link>}
          {user.bio && <p className="mt-3 whitespace-pre-line text-slate-700">{user.bio}</p>}
          <p className="mt-3 text-sm text-slate-500">
            All orders and questions about {user.username}'s products are handled by our team.{' '}
            <Link to="/contact" className="text-amber-700 underline">Contact us</Link> and we will connect you.
          </p>
        </div>
      </div>
      <div className="card">
        <h2 className="mb-4 text-xl font-bold">Products by {user.username}</h2>
        {products.length ? (
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {products.map((p) => (
              <Link key={p.id} to={`/product/${p.id}`} className="rounded bg-slate-50 p-3 transition hover:shadow">
                <div className="aspect-square overflow-hidden rounded bg-gray-100">{p.image && <Picture value={p.image} alt={p.name} sizes="(min-width: 640px) 22vw, 45vw" />}</div>
                <p className="mt-2 font-semibold">{p.name}</p>
                <p className="text-sm text-amber-700">{kes(p.price)}</p>
              </Link>
            ))}
          </div>
        ) : (
          <p className="text-slate-500">No products listed yet.</p>
        )}
      </div>
      <div className="card">
        <h2 className="mb-4 text-xl font-bold">Recent reviews by {user.username}</h2>
        {reviews.length ? (
          <div className="divide-y">
            {reviews.map((r) => (
              <div key={r.id} className="py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {r.product ? <Link to={`/product/${r.product.id}`} className="font-semibold text-amber-700 hover:underline">{r.product.name}</Link> : <span className="font-semibold">Product</span>}
                  <Stars rating={r.rating} />
                </div>
                {r.comment && <p className="mt-1 text-slate-700">{r.comment}</p>}
                <p className="text-xs text-slate-400">{date(r.createdAt)}</p>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-slate-500">No reviews yet.</p>
        )}
      </div>
    </section>
  );
}
