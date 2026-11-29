import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { AdminNav } from '../../components/AdminNav';
import { Empty, ErrorState, PageHeader, Spinner } from '../../components/ui';
import { useAction } from '../../hooks/useAction';
import { useSeo } from '../../hooks/useSeo';
import { api } from '../../services/api';
import type { BlogCard } from '../../types';
import { date } from '../../utils/format';

function Row({ p }: { p: BlogCard }) {
  const del = useAction(() => api<{ message: string }>(`/api/admin/blog/${p.id}`, { method: 'DELETE' }), { invalidate: [['admin', 'blog'], ['blog']], confirm: 'Delete this post?' });
  return (
    <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
      <div>
        <p className="font-semibold">{p.title}</p>
        <p className="text-xs text-slate-500">
          <span className={`mr-2 rounded px-1.5 py-0.5 font-semibold ${p.published ? 'bg-green-100 text-green-800' : 'bg-slate-100 text-slate-700'}`}>{p.published ? 'Published' : 'Draft'}</span>
          {date(p.createdAt)}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {p.published && <Link to={`/blog/${encodeURIComponent(p.slug)}`} className="btn-outline px-3 py-1.5">View</Link>}
        <Link to={`/admin/blog/${p.id}/edit`} className="btn-outline px-3 py-1.5">Edit</Link>
        <button type="button" disabled={del.isPending} onClick={() => del.run()} className="btn-danger px-3 py-1.5">Delete</button>
      </div>
    </div>
  );
}

export default function BlogList() {
  useSeo('Manage Blog', { noindex: true });
  const q = useQuery({ queryKey: ['admin', 'blog'], queryFn: () => api<{ posts: BlogCard[] }>('/api/admin/blog') });
  return (
    <div>
      <AdminNav />
      <PageHeader title="Blog Posts" subtitle="Create and manage news and articles." actions={<Link to="/admin/blog/new" className="btn-primary">New Post</Link>} />
      {q.isPending ? <Spinner /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.data.posts.length ? (
        <div className="space-y-3">{q.data.posts.map((p) => <Row key={p.id} p={p} />)}</div>
      ) : <Empty action={<Link to="/admin/blog/new" className="btn-primary">New Post</Link>}>No posts yet.</Empty>}
    </div>
  );
}
