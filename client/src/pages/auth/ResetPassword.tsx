import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router';
import { z } from 'zod';
import { FormError, PasswordInput, Spinner } from '../../components/ui';
import { useSetMe } from '../../hooks/data';
import { useAction } from '../../hooks/useAction';
import { useSeo } from '../../hooks/useSeo';
import { api } from '../../services/api';

const schema = z
  .object({ password: z.string().min(8, 'Password must be at least 8 characters.'), confirmPassword: z.string() })
  .refine((d) => d.password === d.confirmPassword, { message: 'Passwords do not match.', path: ['confirmPassword'] });
type Values = z.infer<typeof schema>;

export default function ResetPassword() {
  useSeo('Set New Password', { noindex: true });
  const { token = '' } = useParams();
  const navigate = useNavigate();
  const setMe = useSetMe();
  const check = useQuery({ queryKey: ['reset', token], queryFn: () => api<{ valid: boolean }>(`/api/auth/reset-password/${encodeURIComponent(token)}`), retry: 1 });
  const { register, handleSubmit, formState: { errors } } = useForm<Values>({ resolver: zodResolver(schema) });
  const reset = useAction((v: Values) => api<{ message: string }>('/api/auth/reset-password', { body: { ...v, token } }), {
    onSuccess: () => {
      setMe(null);
      navigate('/login');
    },
  });
  if (check.isPending) return <Spinner />;
  if (!check.data?.valid) {
    return (
      <div className="mx-auto max-w-md rounded-lg bg-white p-8 text-center shadow-md">
        <h1 className="text-xl font-bold">Link expired</h1>
        <p className="mt-2 text-slate-600">That reset link is invalid or has expired. Please request a new one.</p>
        <Link to="/forgot-password" className="btn-primary mt-5">Request a new link</Link>
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-md">
      <div className="rounded-lg bg-white p-6 shadow-md md:p-8">
        <h1 className="mb-4 text-2xl font-bold text-slate-900">Create New Password</h1>
        <FormError error={reset.error} />
        <form onSubmit={handleSubmit((v) => reset.run(v))} className="space-y-4" noValidate>
          <PasswordInput id="n-pass" label="New password" autoComplete="new-password" error={errors.password?.message} {...register('password')} />
          <PasswordInput id="n-pass2" label="Confirm new password" autoComplete="new-password" error={errors.confirmPassword?.message} {...register('confirmPassword')} />
          <button type="submit" disabled={reset.isPending} className="btn-primary w-full py-3">{reset.isPending ? 'Saving…' : 'Reset Password'}</button>
        </form>
      </div>
    </div>
  );
}
