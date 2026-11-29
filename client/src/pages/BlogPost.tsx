import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { ErrorState, Picture, Spinner } from '../components/ui';
import { useSeo } from '../hooks/useSeo';
import { api } from '../services/api';
import type { BlogCard } from '../types';
import { date } from '../utils/format';

export default function BlogPost() {
  const { slug = '' } = useParams();
  const q = useQuery({
    queryKey: ['blog', slug],
    queryFn: () => api<{ post: BlogCard & { body: string } }>(`/api/blog/${encodeURIComponent(slug)}`),
  });
  const post = q.data?.post;
  useSeo(post?.title || 'Blog', { description: post?.body.replace(/\s+/g, ' ').slice(0, 158), noindex: q.isError });
  if (q.isPending) return <Spinner />;
  if (q.isError || !post) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  return (
    <article className="mx-auto max-w-3xl rounded bg-white p-6 shadow-sm md:p-10">
      <nav aria-label="Breadcrumb" className="text-sm">
        <Link to="/blog" className="text-amber-700 hover:underline">&larr; Back to Blog</Link>
      </nav>
      <h1 className="mt-4 text-3xl font-bold text-slate-900 md:text-4xl">{post.title}</h1>
      <p className="mt-2 text-sm text-slate-500">
        {date(post.createdAt)}
        {post.author ? ` · ${post.author.username}` : ''}
      </p>
      {post.image && <Picture value={post.image} alt={post.title} className="mt-5 w-full rounded object-cover" size="full" eager sizes="92vw" width={1200} height={675} />}
      {/* Plain text with line breaks, exactly as written: never rendered as HTML. */}
      <div className="mt-6 whitespace-pre-line leading-relaxed text-slate-800">{post.body}</div>
    </article>
  );
}
