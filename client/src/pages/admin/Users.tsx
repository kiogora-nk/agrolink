import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { AdminNav } from '../../components/AdminNav';
import { Empty, ErrorState, PageHeader, Spinner, VerifiedBadge } from '../../components/ui';
import { useMe } from '../../hooks/data';
import { useAction } from '../../hooks/useAction';
import { useSeo } from '../../hooks/useSeo';
import { api } from '../../services/api';
import { date } from '../../utils/format';

type AdminUser = {
  id: string; username: string; email: string; phone: string; role: string; verified: boolean;
  isActive: boolean; batchNumber: string; createdAt: string; system: boolean; location: string;
};
const ROLES = ['customer', 'farmer', 'cashier', 'admin', 'chief_admin'];
const inv = { invalidate: [['admin', 'users']] };

function UserCard({ u, chief, me }: { u: AdminUser; chief: boolean; me: string }) {
  const [role, setRole] = useState(u.role);
  const [batch, setBatch] = useState(u.batchNumber);
  const setRoleA = useAction(() => api<{ message: string }>(`/api/chief/users/${u.id}/role`, { body: { role } }), inv);
  const verify = useAction(() => api<{ message: string }>(`/api/chief/users/${u.id}/verify`, { method: 'POST' }), inv);
  const batchA = useAction(() => api<{ message: string }>(`/api/chief/users/${u.id}/batch-number`, { body: { batchNumber: batch } }), inv);
  const suspend = useAction(() => api<{ message: string }>(`/api/admin/users/${u.id}/suspend`, { method: 'POST' }), {
    ...inv,
    confirm: u.isActive ? `Suspend ${u.username}? They will be signed out and unable to log in.` : undefined,
  });
  return (
    <div className="card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold">
            <Link to={`/u/${encodeURIComponent(u.username)}`} className="hover:text-amber-700">{u.username}</Link> <VerifiedBadge user={u} />
            {u.system && <span className="ml-2 rounded bg-slate-100 px-1.5 text-xs text-slate-500">starter reviewer</span>}
          </p>
          <p className="break-all text-sm text-slate-600">{u.email}{u.phone && ` · ${u.phone}`}</p>
          <p className="text-xs text-slate-500">
            <span className="capitalize">{u.role.replace('_', ' ')}</span> · Joined {date(u.createdAt)}
            {u.batchNumber && ` · Batch ${u.batchNumber}`}
          </p>
        </div>
        <span className={`rounded px-2 py-1 text-xs font-semibold ${u.isActive ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'}`}>{u.isActive ? 'Active' : 'Suspended'}</span>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {chief && (
          <form onSubmit={(e) => { e.preventDefault(); setRoleA.run(); }} className="flex items-center gap-1">
            <label htmlFor={`role-${u.id}`} className="sr-only">Role</label>
            <select id={`role-${u.id}`} value={role} onChange={(e) => setRole(e.target.value)} className="rounded border border-slate-300 px-2 py-1.5 text-sm">
              {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
            <button type="submit" disabled={setRoleA.isPending || role === u.role} className="btn-dark px-3 py-1.5">Set role</button>
          </form>
        )}
        {chief && (
          <button type="button" disabled={verify.isPending} onClick={() => verify.run()} className="btn-outline px-3 py-1.5">{u.verified ? 'Unverify' : 'Verify'}</button>
        )}
        {chief && u.role === 'chief_admin' && (
          <form onSubmit={(e) => { e.preventDefault(); batchA.run(); }} className="flex items-center gap-1">
            <input value={batch} onChange={(e) => setBatch(e.target.value)} maxLength={20} placeholder="None" aria-label="Batch number" className="w-28 rounded border border-slate-300 px-2 py-1.5 text-sm uppercase" />
            <button type="submit" disabled={batchA.isPending || batch === u.batchNumber} className="btn-outline px-3 py-1.5">{u.batchNumber ? 'Update' : 'Grant'}</button>
          </form>
        )}
        <Link to={`/admin/users/${u.id}/message`} className="btn-outline px-3 py-1.5">Message</Link>
        {u.role !== 'chief_admin' && u.id !== me && (
          <button type="button" disabled={suspend.isPending} onClick={() => suspend.run()} className={u.isActive ? 'btn-danger px-3 py-1.5' : 'btn bg-green-600 px-3 py-1.5 text-white'}>
            {u.isActive ? 'Suspend' : 'Activate'}
          </button>
        )}
      </div>
    </div>
  );
}

export default function AdminUsers() {
  useSeo('Manage Users', { noindex: true });
  const { user } = useMe();
  const chief = Boolean(user?.can.chief);
  const [search, setSearch] = useState('');
  const q = useQuery({ queryKey: ['admin', 'users'], queryFn: () => api<{ users: AdminUser[] }>('/api/admin/users') });
  const s = search.trim().toLowerCase();
  const list = (q.data?.users ?? []).filter((u) => !s || `${u.username} ${u.email} ${u.phone} ${u.role}`.toLowerCase().includes(s));
  return (
    <div>
      <AdminNav />
      <PageHeader
        title="Manage Users"
        subtitle={`Suspend accounts${chief ? ', assign roles, verify members and grant batch numbers' : ''}.`}
        actions={chief && <Link to="/chief-admin/create-admin" className="btn-primary">+ Create Admin</Link>}
      />
      <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Filter by name, email, phone or role..." aria-label="Filter users" className="input mb-4 mt-0" />
      {q.isPending ? <Spinner /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : list.length ? (
        <div className="grid gap-3 lg:grid-cols-2">
          {list.map((u) => <UserCard key={`${u.id}-${u.role}-${u.batchNumber}-${u.verified}-${u.isActive}`} u={u} chief={chief} me={user?.id ?? ''} />)}
        </div>
      ) : <Empty>No users found.</Empty>}
    </div>
  );
}
