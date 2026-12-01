import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { AdminNav } from '../../components/AdminNav';
import { ErrorState, FormError, PageHeader, Spinner } from '../../components/ui';
import { useAskPassword } from '../../context/ConfirmContext';
import { useAction } from '../../hooks/useAction';
import { useSeo } from '../../hooks/useSeo';
import { api } from '../../services/api';

type RoleRow = { key: string; label: string; configurable: boolean; permissions: string[]; defaults?: string[] };
type Data = { catalog: Array<{ key: string; label: string }>; roles: RoleRow[] };

const GROUPS: Array<[string, RegExp]> = [
  ['People', /^(users|admins)\./],
  ['Shop', /^(products|orders|pos)\./],
  ['Money', /^(payments|subscriptions)\./],
  ['Content & contact', /^(content|messages|training|notifications)\./],
  ['Oversight', /^(reports|analytics|audit_logs|errors|settings)\./],
];

export default function Roles() {
  useSeo('Roles & permissions', { noindex: true });
  const askPassword = useAskPassword();
  const q = useQuery({ queryKey: ['chief', 'roles'], queryFn: () => api<Data>('/api/chief/roles') });
  const [tab, setTab] = useState('admin');
  const [draft, setDraft] = useState<Record<string, string[]>>({});
  useEffect(() => {
    if (q.data) setDraft(Object.fromEntries(q.data.roles.filter((r) => r.configurable).map((r) => [r.key, [...r.permissions].sort()])));
  }, [q.data]);
  const save = useAction((confirmPassword: string) => api<{ message: string }>('/api/chief/roles', { method: 'PUT', body: { roles: draft, confirmPassword } }), {
    invalidate: [['chief', 'roles'], ['me']],
  });

  if (q.isPending) return <div><AdminNav /><Spinner /></div>;
  if (q.isError) return <div><AdminNav /><ErrorState error={q.error} onRetry={() => q.refetch()} /></div>;
  const roles = q.data.roles;
  const current = roles.find((r) => r.key === tab)!;
  const saved = Object.fromEntries(roles.filter((r) => r.configurable).map((r) => [r.key, [...r.permissions].sort()]));
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const list = current.configurable ? draft[tab] || [] : current.permissions;
  const toggle = (perm: string) => setDraft({ ...draft, [tab]: list.includes(perm) ? list.filter((p) => p !== perm) : [...list, perm].sort() });
  const submit = async () => {
    const changed = roles.filter((r) => r.configurable && JSON.stringify(draft[r.key]) !== JSON.stringify(saved[r.key])).map((r) => r.label).join(', ');
    const pw = await askPassword(`Save new permissions for: ${changed}? They take effect immediately.`);
    if (pw) void save.run(pw);
  };

  return (
    <div className="space-y-4">
      <AdminNav />
      <PageHeader title="Roles & permissions" subtitle="Choose what each kind of staff account may do. The server enforces this on every request." />
      <div className="-mx-4 overflow-x-auto px-4" role="tablist" aria-label="Roles">
        <div className="flex w-max gap-2">
          {roles.map((r) => (
            <button key={r.key} type="button" role="tab" aria-selected={tab === r.key} onClick={() => setTab(r.key)}
              className={`whitespace-nowrap rounded-full px-4 py-2 text-sm font-semibold ${tab === r.key ? 'bg-slate-900 text-amber-300' : 'bg-white text-slate-700 shadow-sm'}`}>
              {r.label} <span className="opacity-70">({(r.configurable ? draft[r.key] || [] : r.permissions).length})</span>
            </button>
          ))}
        </div>
      </div>

      <section className="card" role="tabpanel" aria-label={`${current.label} permissions`}>
        {!current.configurable && (
          <p className="mb-3 rounded bg-slate-50 p-3 text-sm text-slate-700">
            {current.key === 'chief_admin'
              ? 'The chief admin always has every permission. This cannot be reduced.'
              : `${current.label} accounts never get admin permissions. They use their own account features only (ordering, listing produce).`}
          </p>
        )}
        <div className="grid gap-5 md:grid-cols-2">
          {GROUPS.map(([group, rx]) => {
            const items = q.data.catalog.filter((c) => rx.test(c.key));
            return (
              <fieldset key={group}>
                <legend className="mb-1 text-sm font-bold uppercase tracking-wide text-slate-500">{group}</legend>
                <ul className="space-y-1">
                  {items.map((c) => (
                    <li key={c.key}>
                      <label className={`flex items-start gap-2 rounded p-1.5 text-sm ${current.configurable ? 'cursor-pointer hover:bg-slate-50' : 'opacity-80'}`}>
                        <input type="checkbox" className="mt-0.5 h-4 w-4" checked={list.includes(c.key)} disabled={!current.configurable} onChange={() => toggle(c.key)} />
                        <span><span className="font-semibold">{c.label}</span> <span className="font-mono text-xs text-slate-500">{c.key}</span></span>
                      </label>
                    </li>
                  ))}
                </ul>
              </fieldset>
            );
          })}
        </div>
        {current.configurable && current.defaults && (
          <button type="button" onClick={() => setDraft({ ...draft, [tab]: [...current.defaults!].sort() })} className="mt-3 text-sm font-semibold text-slate-600 underline">Reset {current.label.toLowerCase()} to the defaults</button>
        )}
      </section>

      <FormError error={save.error} />
      <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center gap-3 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0">
        <button type="button" onClick={submit} disabled={!dirty || save.isPending} className="btn-primary">{save.isPending ? 'Saving…' : 'Save permissions'}</button>
        {dirty ? <span className="text-sm font-semibold text-amber-700">Unsaved changes</span> : <span className="text-sm text-slate-500">All changes saved</span>}
        {dirty && <button type="button" onClick={() => setDraft(saved)} className="text-sm font-semibold text-slate-600 underline">Discard</button>}
      </div>
    </div>
  );
}
