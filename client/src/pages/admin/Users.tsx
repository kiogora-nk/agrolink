import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { AdminNav } from '../../components/AdminNav';
import { Empty, ErrorState, PageHeader, Pagination, Spinner, VerifiedBadge } from '../../components/ui';
import { useMe } from '../../hooks/data';
import { useSeo } from '../../hooks/useSeo';
import { api } from '../../services/api';
import type { Role } from '../../types';
import { date } from '../../utils/format';
import { creatableRoles, ROLE_LABEL, ROLE_ORDER, ROLE_TONE } from '../../utils/roles';

export type AdminUser = {
  id: string; username: string; email: string; phone: string; role: Role; roleLabel: string; verified: boolean;
  isActive: boolean; batchNumber: string; createdAt: string; lastLogin: string | null; location: string; bio: string;
};
type ListData = {
  users: AdminUser[]; page: number; pages: number; total: number;
  stats: { total: number; admins: number; active: number; suspended: number };
  recent: Array<{ id: string; username: string; role: Role; createdAt: string }>;
};

export function RoleBadge({ role }: { role: Role }) {
  return <span className={`inline-block rounded px-2 py-0.5 text-xs font-semibold ${ROLE_TONE[role] || 'bg-slate-100'}`}>{ROLE_LABEL[role] || role}</span>;
}
export function StatusPill({ active }: { active: boolean }) {
  return <span className={`inline-block rounded px-2 py-0.5 text-xs font-semibold ${active ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'}`}>{active ? 'Active' : 'Suspended'}</span>;
}

export default function AdminUsers() {
  useSeo('Users', { noindex: true });
  const { user } = useMe();
  const [params, setParams] = useSearchParams();
  const f = { q: params.get('q') || '', role: params.get('role') || 'all', status: params.get('status') || 'all', page: Number(params.get('page')) || 1 };
  const [term, setTerm] = useState(f.q);
  const set = (patch: Partial<typeof f>) => {
    const next = { ...f, page: 1, ...patch };
    const p = new URLSearchParams();
    if (next.q) p.set('q', next.q);
    if (next.role !== 'all') p.set('role', next.role);
    if (next.status !== 'all') p.set('status', next.status);
    if (next.page > 1) p.set('page', String(next.page));
    setParams(p, { replace: true });
  };
  const qs = new URLSearchParams({ q: f.q, role: f.role, status: f.status, page: String(f.page) });
  const q = useQuery({ queryKey: ['admin', 'users', f], queryFn: () => api<ListData>(`/api/admin/users?${qs}`), placeholderData: keepPreviousData });
  const canAdd = creatableRoles(user).length > 0;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    set({ q: term.trim() });
  };
  const d = q.data;

  return (
    <div>
      <AdminNav />
      <PageHeader title="Users" subtitle="Everyone registered on the site, and the people who run it." actions={canAdd && <Link to="/admin/users/new" className="btn-primary">+ Add user</Link>} />

      {d && (
        <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
          {([['Registered users', d.stats.total, 'all', 'all'], ['Administrators', d.stats.admins, 'staff_all', 'all'], ['Active', d.stats.active, 'all', 'active'], ['Suspended', d.stats.suspended, 'all', 'suspended']] as const).map(([label, n, role, status]) => (
            <button key={label} type="button" onClick={() => set({ role, status, q: '' })} className="card p-4 text-left hover:ring-2 hover:ring-amber-300">
              <p className="text-xs uppercase tracking-wide text-slate-500">{label}</p>
              <p className="text-2xl font-bold tabular-nums">{n}</p>
            </button>
          ))}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[1fr_16rem]">
        <section aria-label="User list">
          <form onSubmit={submit} className="mb-3 flex flex-wrap gap-2" role="search">
            <div className="flex w-full gap-2 sm:w-auto sm:flex-1">
              <input type="search" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Name, email or phone" aria-label="Search users" className="input mt-0 min-w-0 flex-1" />
              <button type="submit" className="btn-dark">Search</button>
            </div>
            <select aria-label="Role" value={f.role} onChange={(e) => set({ role: e.target.value })} className="input mt-0 w-auto">
              <option value="all">All roles</option>
              <option value="staff_all">All staff &amp; admins</option>
              {ROLE_ORDER.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
            </select>
            <select aria-label="Status" value={f.status} onChange={(e) => set({ status: e.target.value })} className="input mt-0 w-auto">
              <option value="all">Any status</option>
              <option value="active">Active</option>
              <option value="suspended">Suspended</option>
            </select>
          </form>
          {q.isPending ? <Spinner /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : d!.users.length ? (
            <>
              <p className="mb-2 text-sm text-slate-600">{d!.total} user{d!.total === 1 ? '' : 's'}</p>
              <ul className="space-y-2">
                {d!.users.map((u) => (
                  <li key={u.id}>
                    <Link to={`/admin/users/${u.id}`} className="card flex flex-wrap items-center justify-between gap-2 p-4 hover:ring-2 hover:ring-amber-300">
                      <div className="min-w-0">
                        <p className="font-semibold">{u.username} <VerifiedBadge user={u} /></p>
                        <p className="break-all text-sm text-slate-600">{u.email}{u.phone && ` · ${u.phone}`}</p>
                        <p className="text-xs text-slate-500">Joined {date(u.createdAt)}{u.lastLogin ? ` · Last sign-in ${date(u.lastLogin)}` : ' · Never signed in'}</p>
                      </div>
                      <div className="flex flex-wrap gap-1.5"><RoleBadge role={u.role} /><StatusPill active={u.isActive} /></div>
                    </Link>
                  </li>
                ))}
              </ul>
              <Pagination page={d!.page} pages={d!.pages} onPage={(page) => set({ page })} />
            </>
          ) : <Empty>No users match.</Empty>}
        </section>
        {d && d.recent.length > 0 && (
          <aside className="card h-fit" aria-labelledby="recentH">
            <h2 id="recentH" className="font-bold">Recently registered</h2>
            <ul className="mt-2 divide-y text-sm">
              {d.recent.map((r) => (
                <li key={r.id} className="py-2">
                  <Link to={`/admin/users/${r.id}`} className="font-semibold hover:text-amber-700">{r.username}</Link>
                  <p className="text-xs text-slate-500">{ROLE_LABEL[r.role]} · {date(r.createdAt)}</p>
                </li>
              ))}
            </ul>
          </aside>
        )}
      </div>
    </div>
  );
}
