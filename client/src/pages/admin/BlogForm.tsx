import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { AdminNav } from '../../components/AdminNav';
import { ErrorState, Picture, Spinner } from '../../components/ui';
import { useAction } from '../../hooks/useAction';
import { useSeo } from '../../hooks/useSeo';
import { api, toForm } from '../../services/api';
import type { BlogCard } from '../../types';

export default function BlogForm() {
  const { id } = useParams();
  const editing = Boolean(id);
  useSeo(editing ? 'Edit Post' : 'New Post', { noindex: true });
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ['admin', 'blog', id], queryFn: () => api<{ post: BlogCard & { body: string } }>(`/api/admin/blog/${id}`), enabled: editing });
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [published, setPublished] = useState(true);
  const [imageUrl, setImageUrl] = useState('');
  const [image, setImage] = useState<File | null>(null);
  useEffect(() => {
    const p = q.data?.post;
    if (!p) return;
    setTitle(p.title);
    setBody(p.body);
    setPublished(p.published);
    setImageUrl(p.image.startsWith('http') && !p.image.includes('res.cloudinary.com') ? p.image : '');
  }, [q.data]);
  const save = useAction(
    () => api<{ message: string }>(editing ? `/api/admin/blog/${id}` : '/api/admin/blog', { method: editing ? 'PUT' : 'POST', form: toForm({ title, body, published, imageUrl, image }) }),
    { invalidate: [['admin', 'blog'], ['blog']], onSuccess: () => navigate('/admin/blog') },
  );
  if (editing && q.isPending) return <Spinner />;
  if (editing && q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (title.trim()) save.run();
  };
  return (
    <div className="mx-auto max-w-3xl">
      <AdminNav />
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-bold">{editing ? 'Edit Post' : 'New Post'}</h1>
        <Link to="/admin/blog" className="text-sm font-semibold text-amber-700">Back to Blog</Link>
      </div>
      <form onSubmit={submit} className="card space-y-4">
        <div>
          <label htmlFor="b-title" className="label">Title</label>
          <input id="b-title" required value={title} onChange={(e) => setTitle(e.target.value)} className="input" />
        </div>
        <div>
          <label htmlFor="b-body" className="label">Body</label>
          <textarea id="b-body" rows={12} value={body} onChange={(e) => setBody(e.target.value)} className="input" />
          <p className="mt-1 text-xs text-slate-500">Plain text. Line breaks are kept as written.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
          <div>
            <label htmlFor="b-img" className="label">Cover image upload</label>
            <input id="b-img" type="file" accept="image/*" onChange={(e) => setImage(e.target.files?.[0] ?? null)} className="mt-1 block w-full text-sm text-slate-600 file:mr-3 file:rounded file:border-0 file:bg-amber-50 file:px-3 file:py-2 file:font-semibold file:text-amber-800" />
            <label htmlFor="b-url" className="label mt-3">or Image URL</label>
            <input id="b-url" value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} className="input" placeholder="https://..." />
          </div>
          {q.data?.post.image && <div className="h-24 w-32 overflow-hidden rounded bg-slate-100"><Picture value={q.data.post.image} alt="Current cover" /></div>}
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={published} onChange={(e) => setPublished(e.target.checked)} className="h-5 w-5" /> Published</label>
        <button type="submit" disabled={save.isPending || !title.trim()} className="btn-primary">{save.isPending ? 'Saving…' : editing ? 'Save Changes' : 'Create Post'}</button>
      </form>
    </div>
  );
}
