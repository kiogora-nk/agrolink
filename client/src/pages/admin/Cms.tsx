import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { AdminNav } from '../../components/AdminNav';
import { ErrorState, PageHeader, Picture, Spinner } from '../../components/ui';
import { useAction } from '../../hooks/useAction';
import { useSeo } from '../../hooks/useSeo';
import { api } from '../../services/api';

type Field = { key: string; label: string; kind: 'text' | 'textarea' | 'image' };

export default function Cms() {
  useSeo('Site Content', { noindex: true });
  const q = useQuery({ queryKey: ['admin', 'cms'], queryFn: () => api<{ fields: Field[]; values: Record<string, string> }>('/api/admin/cms') });
  const [values, setValues] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<Record<string, File | null>>({});
  const [remove, setRemove] = useState<Record<string, boolean>>({});
  useEffect(() => {
    if (q.data) setValues(q.data.values);
  }, [q.data]);
  const save = useAction(
    () => {
      const fd = new FormData();
      for (const f of q.data!.fields) {
        if (f.kind === 'image') {
          if (files[f.key]) fd.append(f.key, files[f.key]!);
          else if (remove[f.key]) fd.append(`${f.key}__remove`, '1');
        } else fd.append(f.key, values[f.key] ?? '');
      }
      return api<{ message: string }>('/api/admin/cms', { method: 'PUT', form: fd });
    },
    { invalidate: [['admin', 'cms'], ['config'], ['home']], onSuccess: () => { setFiles({}); setRemove({}); } },
  );
  if (q.isPending) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.run();
  };
  return (
    <div className="mx-auto max-w-3xl">
      <AdminNav />
      <PageHeader title="Site Content" subtitle="Edit the copy shown on the public homepage, about and contact sections." />
      <form onSubmit={submit} className="card space-y-5">
        {q.data.fields.map((f) => (
          <div key={f.key}>
            <label htmlFor={`cms-${f.key}`} className="label">{f.label}</label>
            {f.kind === 'textarea' ? (
              <textarea id={`cms-${f.key}`} rows={3} value={values[f.key] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} className="input" />
            ) : f.kind === 'image' ? (
              <div className="mt-1 flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="h-24 w-32 shrink-0 overflow-hidden rounded bg-slate-100">
                  {values[f.key] && !remove[f.key] ? <Picture value={values[f.key]} alt={f.label} /> : <div className="flex h-full items-center justify-center text-xs text-slate-400">Product photo</div>}
                </div>
                <div className="flex-1">
                  <input id={`cms-${f.key}`} type="file" accept="image/*" onChange={(e) => setFiles((s) => ({ ...s, [f.key]: e.target.files?.[0] ?? null }))} className="block w-full text-sm text-slate-600 file:mr-3 file:rounded file:border-0 file:bg-amber-50 file:px-3 file:py-2 file:font-semibold file:text-amber-800" />
                  <p className="mt-1 text-xs text-slate-500">Leave empty to keep the current picture. Without one, the homepage uses a product photo.</p>
                  {values[f.key] && (
                    <label className="mt-1 flex items-center gap-2 text-xs text-slate-600">
                      <input type="checkbox" checked={Boolean(remove[f.key])} onChange={(e) => setRemove((s) => ({ ...s, [f.key]: e.target.checked }))} /> Remove this picture
                    </label>
                  )}
                </div>
              </div>
            ) : (
              <input id={`cms-${f.key}`} value={values[f.key] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} className="input" />
            )}
          </div>
        ))}
        <button type="submit" disabled={save.isPending} className="btn-primary">{save.isPending ? 'Saving…' : 'Save Content'}</button>
      </form>
    </div>
  );
}
