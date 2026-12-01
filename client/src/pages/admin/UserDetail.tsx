import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { AdminNav } from '../../components/AdminNav';
import { ErrorState, FormError, Spinner, VerifiedBadge } from '../../components/ui';
import { useAskPassword, useConfirm } from '../../context/ConfirmContext';
import { useCan, useMe } from '../../hooks/data';
import { useAction } from '../../hooks/useAction';
import { useSeo } from '../../hooks/useSeo';
import { api } from '../../services/api';
import type { Role } from '../../types';
import { date } from '../../utils/format';
import { isPrivileged, ROLE_LABEL } from '../../utils/roles';
import { RoleBadge, StatusPill, type AdminUser } from './Users';

export type AuditEntry = {
  id: string; action: string; category: string; status: 'success' | 'failure'; message: string; actor: string; actorRole: string;
  targetType: string; targetLabel: string; targetId: string; before: unknown; after: unknown; ip: string; userAgent: string; createdAt: string;
};
type Detail = {
  user: AdminUser;
  permissions: string[];
  activity: AuditEntry[];
  logins: AuditEntry[];
  allowed: { edit: boolean; suspend: boolean; resetPassword: boolean; delete: boolean; roles: Role[] };
};

/** Plain-language name for an audit action. */
export function actionLabel(a: string): string {
  const known: Record<string, string> = {
    'auth.login': 'Signed in', 'auth.login_failed': 'Failed sign-in', 'auth.login_blocked': 'Sign-in blocked (suspended)',
    'auth.password_reset': 'Reset own password', 'auth.password_change': 'Changed own password',
    'user.create': 'Created account', 'user.update': 'Edited details', 'user.role_change': 'Changed role', 'user.suspend': 'Suspended account',
    'user.activate': 'Reactivated account', 'user.delete': 'Deleted account', 'user.password_reset_link': 'Sent password-reset link',
    'roles.permissions_change': 'Changed role permissions', 'access.denied': 'Access denied', 'reauth.failed': 'Wrong password on a sensitive action',
    'chief.bootstrap': 'Chief admin initialised', 'chief.recovery': 'Chief admin recovery',
  };
  return known[a] || a.replace(/^(admin|chief|pos):/, '$1 · ');
}

export function AuditRow({ e }: { e: AuditEntry }) {
  return (
    <li className="py-2 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p>
          <span className={e.status === 'failure' ? 'font-semibold text-red-700' : 'font-semibold'}>{actionLabel(e.action)}</span>
          {e.targetLabel && <span className="text-slate-600"> · {e.targetLabel}</span>}
          {e.actor && <span className="text-slate-600"> · by {e.actor}{e.actorRole ? ` (${ROLE_LABEL[e.actorRole as Role] || e.actorRole})` : ''}</span>}
        </p>
        <span className="text-xs text-slate-500">{date(e.createdAt, true)}</span>
      </div>
      {(e.message || e.ip) && <p className="text-xs text-slate-500">{e.message}{e.message && e.ip ? ' · ' : ''}{e.ip && `IP ${e.ip}`}</p>}
      {(e.before != null || e.after != null) && (
        <details className="mt-1">
          <summary className="cursor-pointer text-xs font-semibold text-slate-600">Before / after</summary>
          <pre className="mt-1 max-h-60 overflow-auto rounded bg-slate-900 p-2 text-xs text-slate-100">{JSON.stringify({ before: e.before, after: e.after }, null, 2)}</pre>
        </details>
      )}
    </li>
  );
}

export default function UserDetail() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { user: me } = useMe();
  const can = useCan();
  const confirm = useConfirm();
  const askPassword = useAskPassword();
  const q = useQuery({ queryKey: ['admin', 'users', 'detail', id], queryFn: () => api<Detail>(`/api/admin/users/${id}`) });
  useSeo(q.data ? q.data.user.username : 'User', { noindex: true });
  const inv = { invalidate: [['admin', 'users']] };
  const [form, setForm] = useState({ username: '', email: '', phone: '', location: '', bio: '' });
  const [role, setRole] = useState<Role>('customer');
  const [reason, setReason] = useState('');
  const [batch, setBatch] = useState('');
  const [resetLink, setResetLink] = useState('');
  useEffect(() => {
    if (!q.data) return;
    const u = q.data.user;
    setForm({ username: u.username, email: u.email, phone: u.phone, location: u.location, bio: u.bio });
    setRole(u.role);
    setBatch(u.batchNumber);
  }, [q.data]);

  const save = useAction(() => api<{ message: string }>(`/api/admin/users/${id}`, { method: 'PATCH', body: form }), inv);
  const changeRole = useAction((confirmPassword?: string) => api<{ message: string }>(`/api/admin/users/${id}/role`, { body: { role, confirmPassword } }), inv);
  const status = useAction((active: boolean) => api<{ message: string }>(`/api/admin/users/${id}/status`, { body: { active, reason } }), { ...inv, onSuccess: () => setReason('') });
  const reset = useAction(() => api<{ message: string; link?: string }>(`/api/admin/users/${id}/reset-password`, { method: 'POST' }), { onSuccess: (r) => setResetLink(r.link || '') });
  const del = useAction((confirmPassword: string) => api<{ message: string }>(`/api/admin/users/${id}`, { method: 'DELETE', body: { confirmPassword } }), { ...inv, onSuccess: () => navigate('/admin/users') });
  const verify = useAction(() => api<{ message: string }>(`/api/chief/users/${id}/verify`, { method: 'POST' }), inv);
  const grantBatch = useAction(() => api<{ message: string }>(`/api/chief/users/${id}/batch-number`, { body: { batchNumber: batch } }), inv);

  if (q.isPending) return <div><AdminNav /><Spinner /></div>;
  if (q.isError) return <div><AdminNav /><ErrorState error={q.error} onRetry={() => q.refetch()} /></div>;
  const { user: u, allowed } = q.data;
  const self = me?.id === u.id;
  const chief = me?.role === 'chief_admin';

  const submitRole = async (e: FormEvent) => {
    e.preventDefault();
    if (isPrivileged(role) || isPrivileged(u.role)) {
      const pw = await askPassword(`Change ${u.username} from ${ROLE_LABEL[u.role]} to ${ROLE_LABEL[role]}?`);
      if (pw) void changeRole.run(pw);
    } else if (await confirm(`Change ${u.username} from ${ROLE_LABEL[u.role]} to ${ROLE_LABEL[role]}?`)) void changeRole.run(undefined);
  };
  const toggleStatus = async () => {
    if (u.isActive) {
      if (await confirm(`Suspend ${u.username}? They are signed out at once and cannot sign in until reactivated.`)) void status.run(false);
    } else void status.run(true);
  };
  const remove = async () => {
    const pw = await askPassword(`Permanently delete ${u.username}'s account? This cannot be undone.`);
    if (pw) void del.run(pw);
  };

  return (
    <div className="space-y-5">
      <AdminNav />
      <div className="card flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm"><Link to="/admin/users" className="font-semibold text-amber-700">&larr; Users</Link></p>
          <h1 className="text-2xl font-bold">{u.username} <VerifiedBadge user={u} /></h1>
          <p className="break-all text-sm text-slate-600">{u.email}{u.phone && ` · ${u.phone}`}</p>
          <p className="text-xs text-slate-500">Joined {date(u.createdAt)} · {u.lastLogin ? `Last sign-in ${date(u.lastLogin, true)}` : 'Never signed in'}{u.batchNumber && ` · Batch ${u.batchNumber}`}</p>
        </div>
        <div className="flex flex-wrap gap-1.5"><RoleBadge role={u.role} /><StatusPill active={u.isActive} /></div>
      </div>
      {self && <p className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">This is your own account. Change your details on <Link to="/profile" className="font-semibold underline">your profile</Link>; your own access can only be changed by someone else.</p>}

      <div className="grid gap-5 lg:grid-cols-2">
        {allowed.edit && (
          <form onSubmit={(e) => { e.preventDefault(); void save.run(); }} className="card space-y-3" aria-labelledby="editH">
            <h2 id="editH" className="text-lg font-bold">Details</h2>
            <FormError error={save.error} />
            {(['username', 'email', 'phone', 'location'] as const).map((k) => (
              <div key={k}>
                <label htmlFor={`ud-${k}`} className="label capitalize">{k}</label>
                <input id={`ud-${k}`} type={k === 'email' ? 'email' : k === 'phone' ? 'tel' : 'text'} required={k === 'username' || k === 'email'} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} className="input" />
              </div>
            ))}
            <div><label htmlFor="ud-bio" className="label">Bio</label><textarea id="ud-bio" rows={2} maxLength={2000} value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} className="input" /></div>
            <button type="submit" disabled={save.isPending} className="btn-primary">{save.isPending ? 'Saving…' : 'Save details'}</button>
          </form>
        )}

        <div className="space-y-5">
          {allowed.roles.length > 0 && (
            <form onSubmit={submitRole} className="card" aria-labelledby="roleH">
              <h2 id="roleH" className="text-lg font-bold">Role</h2>
              <div className="mt-2 flex flex-wrap gap-2">
                <select aria-label="Role" value={role} onChange={(e) => setRole(e.target.value as Role)} className="input mt-0 w-auto">
                  {[...new Set([u.role, ...allowed.roles])].map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                </select>
                <button type="submit" disabled={changeRole.isPending || role === u.role} className="btn-dark">Change role</button>
              </div>
              <p className="mt-1 text-xs text-slate-500">They are signed out everywhere, so the new access applies at their next sign-in.</p>
            </form>
          )}

          {allowed.suspend && (
            <section className="card" aria-labelledby="statusH">
              <h2 id="statusH" className="text-lg font-bold">Account status</h2>
              {u.isActive && <input aria-label="Reason (optional, kept in the log)" placeholder="Reason (optional, kept in the log)" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} className="input" />}
              <button type="button" onClick={toggleStatus} disabled={status.isPending} className={`mt-2 ${u.isActive ? 'btn-danger' : 'btn bg-green-600 text-white'}`}>{u.isActive ? 'Suspend account' : 'Reactivate account'}</button>
            </section>
          )}

          {(allowed.resetPassword || can('notifications.send')) && (
            <section className="card" aria-labelledby="helpH">
              <h2 id="helpH" className="text-lg font-bold">Help this user</h2>
              <div className="mt-2 flex flex-wrap gap-2">
                {allowed.resetPassword && <button type="button" onClick={() => void reset.run()} disabled={reset.isPending} className="btn-outline">Send password-reset link</button>}
                {can('notifications.send') && <Link to={`/admin/users/${u.id}/message`} className="btn-outline">Message</Link>}
              </div>
              {resetLink && (
                <div className="mt-2">
                  <label htmlFor="rl" className="label">Reset link (valid 1 hour, works once)</label>
                  <input id="rl" readOnly value={resetLink} onFocus={(e) => e.target.select()} className="input font-mono text-xs" />
                  <p className="mt-1 text-xs text-slate-500">The email could not be sent. Share it with {u.username} privately.</p>
                </div>
              )}
            </section>
          )}

          {chief && !self && (
            <section className="card" aria-labelledby="chiefH">
              <h2 id="chiefH" className="text-lg font-bold">Chief admin tools</h2>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => void verify.run()} disabled={verify.isPending} className="btn-outline">{u.verified ? 'Remove verified badge' : 'Give verified badge'}</button>
                {u.role === 'chief_admin' && (
                  <form onSubmit={(e) => { e.preventDefault(); void grantBatch.run(); }} className="flex gap-1">
                    <input value={batch} onChange={(e) => setBatch(e.target.value.toUpperCase())} maxLength={20} placeholder="Batch no." aria-label="Batch number" className="input mt-0 w-32 uppercase" />
                    <button type="submit" disabled={grantBatch.isPending || batch === u.batchNumber} className="btn-outline">{u.batchNumber ? 'Update' : 'Grant'}</button>
                  </form>
                )}
              </div>
            </section>
          )}

          {allowed.delete && (
            <section className="card border border-red-200" aria-labelledby="delH">
              <h2 id="delH" className="text-lg font-bold text-red-800">Delete account</h2>
              <p className="text-sm text-slate-600">Only for accounts with no orders, sales, listings, reviews or subscriptions. Otherwise suspend instead.</p>
              <button type="button" onClick={remove} disabled={del.isPending} className="btn-danger mt-2">Delete {u.username}</button>
            </section>
          )}
        </div>
      </div>

      <section className="card" aria-labelledby="permH">
        <h2 id="permH" className="text-lg font-bold">What {u.username} can do</h2>
        {q.data.permissions.length ? (
          <ul className="mt-2 flex flex-wrap gap-1.5">{q.data.permissions.map((p) => <li key={p} className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs">{p}</li>)}</ul>
        ) : <p className="mt-1 text-sm text-slate-600">No admin permissions: an ordinary {ROLE_LABEL[u.role].toLowerCase()} account.</p>}
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card" aria-labelledby="actH">
          <h2 id="actH" className="text-lg font-bold">Activity history</h2>
          {q.data.activity.length ? <ul className="mt-1 divide-y">{q.data.activity.map((e) => <AuditRow key={e.id} e={e} />)}</ul> : <p className="mt-1 text-sm text-slate-500">Nothing recorded yet.</p>}
        </section>
        <section className="card" aria-labelledby="logH">
          <h2 id="logH" className="text-lg font-bold">Sign-in history</h2>
          {q.data.logins.length ? <ul className="mt-1 divide-y">{q.data.logins.map((e) => <AuditRow key={e.id} e={e} />)}</ul> : <p className="mt-1 text-sm text-slate-500">No sign-ins recorded yet.</p>}
        </section>
      </div>
    </div>
  );
}
