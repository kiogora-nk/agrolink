import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router';
import { z } from 'zod';
import { AdminNav } from '../../components/AdminNav';
import { FieldError, FormError } from '../../components/ui';
import { useAction } from '../../hooks/useAction';
import { useSeo } from '../../hooks/useSeo';
import { api } from '../../services/api';

const schema = z.object({
  username: z.string().trim().min(3, 'Username is required.').max(80),
  email: z.string().trim().email('Please enter a valid email address.'),
  phone: z.string().max(20).optional(),
  password: z.string().min(8, 'At least 8 characters.'),
  role: z.enum(['admin', 'chief_admin', 'farmer', 'cashier']),
});
type Values = z.infer<typeof schema>;

export default function CreateAdmin() {
  useSeo('Create Admin / Staff', { noindex: true });
  const navigate = useNavigate();
  const { register, handleSubmit, formState: { errors } } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { role: 'admin' } });
  const create = useAction((v: Values) => api<{ message: string }>('/api/chief/staff', { body: v }), { invalidate: [['admin', 'users']], onSuccess: () => navigate('/admin/users') });
  return (
    <div className="mx-auto max-w-xl">
      <AdminNav />
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-bold">Create Admin / Staff</h1>
        <Link to="/admin/users" className="text-sm font-semibold text-amber-700">Back to Users</Link>
      </div>
      <p className="mb-4 text-sm text-slate-600">Create a new staff account and assign its role. They will receive their login details by email.</p>
      <FormError error={create.error} />
      <form onSubmit={handleSubmit((v) => create.run(v))} className="card space-y-4" noValidate>
        <div><label htmlFor="s-user" className="label">Username</label><input id="s-user" className="input" {...register('username')} /><FieldError message={errors.username?.message} /></div>
        <div><label htmlFor="s-email" className="label">Email</label><input id="s-email" type="email" className="input" {...register('email')} /><FieldError message={errors.email?.message} /></div>
        <div><label htmlFor="s-phone" className="label">Phone (optional)</label><input id="s-phone" type="tel" className="input" placeholder="0712345678" {...register('phone')} /></div>
        <div>
          <label htmlFor="s-pass" className="label">Temporary Password</label>
          <input id="s-pass" type="text" autoComplete="off" className="input" {...register('password')} />
          <p className="mt-1 text-xs text-slate-500">At least 8 characters. Ask them to change it after first login.</p>
          <FieldError message={errors.password?.message} />
        </div>
        <div>
          <label htmlFor="s-role" className="label">Role</label>
          <select id="s-role" className="input" {...register('role')}>
            <option value="admin">Admin (manage products, orders, messages)</option>
            <option value="chief_admin">Chief Admin (full control + role management)</option>
            <option value="cashier">Cashier (point of sale only)</option>
            <option value="farmer">Farmer (list products)</option>
          </select>
        </div>
        <button type="submit" disabled={create.isPending} className="btn-primary">{create.isPending ? 'Creating…' : 'Create Account'}</button>
      </form>
    </div>
  );
}
