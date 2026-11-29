import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useState, type FormEvent } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useLocation } from 'react-router';
import { z } from 'zod';
import { Avatar, PasswordInput, VerifiedBadge } from '../../components/ui';
import { useMe, useSetMe } from '../../hooks/data';
import { useAction } from '../../hooks/useAction';
import { useSeo } from '../../hooks/useSeo';
import { api, toForm } from '../../services/api';
import type { SessionUser } from '../../types';
import { date } from '../../utils/format';

const pwSchema = z
  .object({
    currentPassword: z.string().min(1, 'Please enter your current password.'),
    newPassword: z.string().min(8, 'New password must be at least 8 characters long.'),
    confirmPassword: z.string(),
  })
  .refine((d) => d.newPassword === d.confirmPassword, { message: 'New passwords do not match.', path: ['confirmPassword'] });
type PwValues = z.infer<typeof pwSchema>;

export default function Profile() {
  useSeo('My Profile', { noindex: true });
  const { user } = useMe();
  const setMe = useSetMe();
  const { hash } = useLocation();
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [location, setLocation] = useState(user?.location ?? '');
  const [bio, setBio] = useState(user?.bio ?? '');
  const [avatar, setAvatar] = useState<File | null>(null);
  useEffect(() => {
    if (hash === '#change-password') document.getElementById('change-password')?.scrollIntoView({ behavior: 'smooth' });
  }, [hash]);

  const save = useAction(() => api<{ user: SessionUser; message: string }>('/api/profile', { method: 'PATCH', form: toForm({ phone, location, bio, avatar }) }), {
    onSuccess: (r) => {
      setMe(r.user);
      setAvatar(null);
    },
  });
  const pw = useForm<PwValues>({ resolver: zodResolver(pwSchema) });
  const change = useAction((v: PwValues) => api<{ message: string }>('/api/auth/change-password', { body: v }), { onSuccess: () => pw.reset() });

  if (!user) return null;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.run();
  };
  return (
    <div className="mx-auto max-w-5xl">
      <h1 className="mb-6 text-3xl font-bold">My Profile</h1>
      <div className="grid gap-6 md:grid-cols-[280px_1fr]">
        <aside className="card h-fit text-center">
          <div className="flex justify-center"><Avatar user={user} size="h-24 w-24" /></div>
          <h2 className="mt-3 text-xl font-bold">{user.username} <VerifiedBadge user={user} /></h2>
          <p className="capitalize text-slate-600">{user.role.replace('_', ' ')}</p>
          <Link to={`/u/${encodeURIComponent(user.username)}`} className="mt-1 inline-block text-sm text-amber-700 hover:underline">View public profile</Link>
          {user.location && <p className="mt-2 text-sm text-slate-600">{user.location}</p>}
          <p className="mt-2 text-xs text-slate-500">Joined: {date(user.createdAt)}</p>
        </aside>
        <div className="space-y-6">
          <div className="card">
            <h3 className="mb-4 text-lg font-bold">Edit Profile</h3>
            <form onSubmit={submit} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="p-user" className="label">Username</label>
                  <input id="p-user" value={user.username} disabled className="input" />
                </div>
                <div>
                  <label htmlFor="p-email" className="label">Email</label>
                  <input id="p-email" value={user.email} disabled className="input" />
                </div>
                <div>
                  <label htmlFor="p-phone" className="label">Phone Number</label>
                  <input id="p-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className="input" autoComplete="tel" />
                </div>
                <div>
                  <label htmlFor="p-loc" className="label">Location</label>
                  <input id="p-loc" value={location} onChange={(e) => setLocation(e.target.value)} className="input" placeholder="e.g., Nairobi, Kenya" />
                </div>
              </div>
              <div>
                <label htmlFor="p-bio" className="label">Bio</label>
                <textarea id="p-bio" rows={3} value={bio} onChange={(e) => setBio(e.target.value)} className="input" placeholder="Tell us about yourself..." />
              </div>
              <div>
                <label htmlFor="p-avatar" className="label">Profile Picture</label>
                <input id="p-avatar" type="file" accept="image/*" onChange={(e) => setAvatar(e.target.files?.[0] ?? null)} className="mt-1 block w-full text-sm text-slate-600 file:mr-3 file:rounded file:border-0 file:bg-amber-50 file:px-3 file:py-2 file:font-semibold file:text-amber-800" />
              </div>
              <button type="submit" disabled={save.isPending} className="btn-primary">{save.isPending ? 'Saving…' : 'Update Profile'}</button>
            </form>
          </div>
          <div className="card" id="change-password">
            <h3 className="mb-4 text-lg font-bold">Change Password</h3>
            <form onSubmit={pw.handleSubmit((v) => change.run(v))} className="space-y-4" noValidate>
              <PasswordInput id="cp-cur" label="Current Password" autoComplete="current-password" error={pw.formState.errors.currentPassword?.message} {...pw.register('currentPassword')} />
              <PasswordInput id="cp-new" label="New Password" autoComplete="new-password" error={pw.formState.errors.newPassword?.message} {...pw.register('newPassword')} />
              <PasswordInput id="cp-conf" label="Confirm New Password" autoComplete="new-password" error={pw.formState.errors.confirmPassword?.message} {...pw.register('confirmPassword')} />
              <button type="submit" disabled={change.isPending} className="btn-dark">{change.isPending ? 'Saving…' : 'Update Password'}</button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
