import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { AdminNav } from '../../components/AdminNav';
import { FormError, PageHeader } from '../../components/ui';
import { useAskPassword } from '../../context/ConfirmContext';
import { useMe } from '../../hooks/data';
import { useAction } from '../../hooks/useAction';
import { useSeo } from '../../hooks/useSeo';
import { api } from '../../services/api';
import type { Role } from '../../types';
import { creatableRoles, isPrivileged, ROLE_LABEL } from '../../utils/roles';

type Created = { message: string; emailed: boolean; link?: string; user: { id: string; username: string } };

export default function UserNew() {
  useSeo('Add user', { noindex: true });
  const { user } = useMe();
  const navigate = useNavigate();
  const askPassword = useAskPassword();
  const [params] = useSearchParams();
  const roles = creatableRoles(user);
  const wanted = params.get('role') as Role | null;
  const [form, setForm] = useState({ username: '', email: '', phone: '', location: '', role: (wanted && roles.includes(wanted) ? wanted : roles[0]) as Role });
  const [done, setDone] = useState<Created | null>(null);
  const create = useAction((confirmPassword?: string) => api<Created>('/api/admin/users', { body: { ...form, confirmPassword } }), {
    invalidate: [['admin', 'users']],
    onSuccess: (r) => setDone(r),
  });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (isPrivileged(form.role)) {
      const pw = await askPassword(`Create ${ROLE_LABEL[form.role].toLowerCase()} account "${form.username}"?`);
      if (pw) void create.run(pw);
      return;
    }
    void create.run(undefined);
  };
  const field = (k: keyof typeof form) => ({ value: form[k], onChange: (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value }) });

  if (!roles.length) return <div><AdminNav /><p className="card">You do not have permission to add users.</p></div>;
  return (
    <div className="mx-auto max-w-xl">
      <AdminNav />
      <PageHeader title="Add user" subtitle="They get an email with a link to choose their own password. Nobody else ever knows it." />
      {done ? (
        <div className="card space-y-3">
          <p className="font-semibold text-green-800">{done.message}</p>
          {done.link && (
            <div>
              <label htmlFor="inviteLink" className="label">Password link (valid 3 days, works once)</label>
              <div className="mt-1 flex gap-2">
                <input id="inviteLink" readOnly value={done.link} className="input mt-0 min-w-0 flex-1 font-mono text-xs" onFocus={(e) => e.target.select()} />
                <button type="button" className="btn-outline" onClick={() => void navigator.clipboard?.writeText(done.link!)}>Copy</button>
              </div>
              <p className="mt-1 text-xs text-slate-500">Send it only to {done.user.username}, privately (e.g. WhatsApp to their own number).</p>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <Link to={`/admin/users/${done.user.id}`} className="btn-primary">Open {done.user.username}</Link>
            <button type="button" className="btn-outline" onClick={() => { setDone(null); setForm({ ...form, username: '', email: '', phone: '', location: '' }); }}>Add another</button>
            <button type="button" className="btn-outline" onClick={() => navigate('/admin/users')}>All users</button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="card space-y-3">
          <FormError error={create.error} />
          <div>
            <label htmlFor="nuRole" className="label">Role</label>
            <select id="nuRole" className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
              {roles.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
            </select>
            {isPrivileged(form.role) && <p className="mt-1 text-xs text-amber-800">You will be asked for your password to confirm.</p>}
          </div>
          <div><label htmlFor="nuName" className="label">Username</label><input id="nuName" required minLength={3} maxLength={80} autoComplete="off" className="input" {...field('username')} /></div>
          <div><label htmlFor="nuEmail" className="label">Email</label><input id="nuEmail" type="email" required maxLength={120} autoComplete="off" className="input" {...field('email')} /></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><label htmlFor="nuPhone" className="label">Phone <span className="font-normal text-slate-500">optional</span></label><input id="nuPhone" type="tel" maxLength={20} className="input" {...field('phone')} /></div>
            <div><label htmlFor="nuLoc" className="label">Location <span className="font-normal text-slate-500">optional</span></label><input id="nuLoc" maxLength={120} className="input" {...field('location')} /></div>
          </div>
          <button type="submit" disabled={create.isPending} className="btn-primary w-full py-3">{create.isPending ? 'Creating…' : `Create ${ROLE_LABEL[form.role].toLowerCase()} account`}</button>
        </form>
      )}
    </div>
  );
}
