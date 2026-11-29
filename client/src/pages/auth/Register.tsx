import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { z } from 'zod';
import { FieldError, FormError, PasswordInput } from '../../components/ui';
import { useConfig, useMe, useSetMe } from '../../hooks/data';
import { useAction } from '../../hooks/useAction';
import { useSeo } from '../../hooks/useSeo';
import { api } from '../../services/api';
import type { SessionUser } from '../../types';
import { safeNext } from './Login';

const schema = z
  .object({
    username: z.string().trim().min(3, 'Username must be at least 3 characters.').max(80).regex(/^[A-Za-z0-9 ._-]+$/, 'Use only letters, numbers, spaces, dots, dashes and underscores.'),
    email: z.string().trim().email('Please enter a valid email address.'),
    phone: z.string().trim().min(1, 'Please provide a phone number — we use it to arrange your orders.').refine((p) => p.replace(/\D/g, '').length >= 9, 'That phone number looks too short. Please enter a valid phone number.'),
    password: z.string().min(8, 'Password must be at least 8 characters.'),
    confirmPassword: z.string(),
    role: z.enum(['customer', 'farmer']),
  })
  .refine((d) => d.password === d.confirmPassword, { message: 'Passwords do not match.', path: ['confirmPassword'] });
type Values = z.infer<typeof schema>;

export default function Register() {
  useSeo('Create Account', { noindex: true });
  const { company } = useConfig();
  const { user } = useMe();
  const setMe = useSetMe();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const { register, handleSubmit, formState: { errors } } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { role: 'customer' } });
  const signup = useAction((v: Values) => api<{ user: SessionUser; message: string }>('/api/auth/register', { body: v }), {
    onSuccess: (res) => {
      setMe(res.user);
      navigate(next, { replace: true });
    },
  });
  if (user && !signup.isSuccess) return <Navigate to={next} replace />;

  return (
    <div className="mx-auto max-w-md">
      <div className="rounded-lg bg-white p-6 shadow-md md:p-8">
        <div className="mb-6 text-center">
          <h1 className="text-2xl font-bold text-slate-900">Join {company.name}</h1>
          <p className="text-slate-600">Create your free account and start trading</p>
        </div>
        <FormError error={signup.error} />
        <form onSubmit={handleSubmit((v) => signup.run(v))} className="space-y-4" noValidate>
          <div>
            <label htmlFor="r-user" className="label">Username</label>
            <input id="r-user" className="input" autoComplete="username" placeholder="Choose a username" {...register('username')} />
            <FieldError message={errors.username?.message} />
          </div>
          <div>
            <label htmlFor="r-email" className="label">Email</label>
            <input id="r-email" type="email" className="input" autoComplete="email" placeholder="Your email address" {...register('email')} />
            <FieldError message={errors.email?.message} />
          </div>
          <div>
            <label htmlFor="r-phone" className="label">Phone number</label>
            <input id="r-phone" type="tel" className="input" autoComplete="tel" placeholder="e.g. 0712 345 678" {...register('phone')} />
            <p className="mt-1 text-xs text-slate-500">Required — we call this number to arrange your orders.</p>
            <FieldError message={errors.phone?.message} />
          </div>
          <PasswordInput id="r-pass" label="Password" autoComplete="new-password" error={errors.password?.message} {...register('password')} />
          <PasswordInput id="r-pass2" label="Confirm Password" autoComplete="new-password" error={errors.confirmPassword?.message} {...register('confirmPassword')} />
          <div>
            <label htmlFor="r-role" className="label">I am joining to</label>
            <select id="r-role" className="input" {...register('role')}>
              <option value="customer">I want to buy produce</option>
              <option value="farmer">I am a farmer / seller</option>
            </select>
          </div>
          <button type="submit" disabled={signup.isPending} className="btn-primary w-full py-3 text-base">
            {signup.isPending ? 'Creating account…' : 'Create Account'}
          </button>
        </form>
        <p className="mt-6 text-center text-sm text-slate-600">
          Already have an account? <Link to="/login" className="font-semibold text-amber-700 hover:underline">Log in</Link>
        </p>
      </div>
    </div>
  );
}
