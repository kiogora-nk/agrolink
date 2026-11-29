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

const schema = z.object({
  username: z.string().trim().min(1, 'Please enter your username or email.'),
  password: z.string().min(1, 'Please enter your password.'),
});
type Values = z.infer<typeof schema>;

/** Only same-site paths are allowed after login (no open redirects). */
export const safeNext = (next: string | null) => (next && next.startsWith('/') && !next.startsWith('//') ? next : '/');

export default function Login() {
  useSeo('Login', { noindex: true });
  const { company } = useConfig();
  const { user } = useMe();
  const setMe = useSetMe();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const { register, handleSubmit, formState: { errors } } = useForm<Values>({ resolver: zodResolver(schema) });
  const login = useAction((v: Values) => api<{ user: SessionUser; message: string }>('/api/auth/login', { body: v }), {
    onSuccess: (res) => {
      setMe(res.user);
      navigate(next, { replace: true });
    },
  });
  if (user && !login.isSuccess) return <Navigate to={next} replace />;

  return (
    <div className="mx-auto max-w-md">
      <div className="rounded-lg bg-white p-6 shadow-md md:p-8">
        <div className="mb-6 text-center">
          <img src="/logo.jpg" alt={`${company.name} logo`} className="mx-auto h-16 w-auto" width="85" height="64" />
          <h1 className="mt-4 text-2xl font-bold text-slate-900">Welcome Back</h1>
          <p className="text-slate-600">Log in to your {company.name} account</p>
        </div>
        <FormError error={login.error} />
        <form onSubmit={handleSubmit((v) => login.run(v))} className="space-y-4" noValidate>
          <div>
            <label htmlFor="l-user" className="label">Username or Email</label>
            <input id="l-user" className="input" autoComplete="username" autoCapitalize="none" {...register('username')} />
            <FieldError message={errors.username?.message} />
          </div>
          <PasswordInput id="l-pass" label="Password" autoComplete="current-password" error={errors.password?.message} {...register('password')} />
          <button type="submit" disabled={login.isPending} className="btn-primary w-full py-3 text-base">
            {login.isPending ? 'Logging in…' : 'Log In'}
          </button>
        </form>
        <div className="mt-6 space-y-2 text-center text-sm">
          <Link to="/forgot-password" className="text-amber-700 hover:underline">Forgot password?</Link>
          <p className="text-slate-600">
            Don't have an account? <Link to={`/register${params.get('next') ? `?next=${encodeURIComponent(next)}` : ''}`} className="font-semibold text-amber-700 hover:underline">Sign up</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
