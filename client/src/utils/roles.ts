import type { Role, SessionUser } from '../types';

export const ROLE_LABEL: Record<Role, string> = {
  chief_admin: 'Chief admin',
  admin: 'Admin',
  staff: 'Staff',
  cashier: 'Cashier',
  farmer: 'Farmer',
  customer: 'Buyer (customer)',
};
export const ROLE_ORDER: Role[] = ['customer', 'farmer', 'cashier', 'staff', 'admin', 'chief_admin'];
export const ROLE_TONE: Record<Role, string> = {
  chief_admin: 'bg-slate-900 text-amber-300',
  admin: 'bg-amber-100 text-amber-900',
  staff: 'bg-sky-100 text-sky-900',
  cashier: 'bg-sky-100 text-sky-900',
  farmer: 'bg-green-100 text-green-900',
  customer: 'bg-slate-100 text-slate-700',
};

/** Creating or touching these roles asks for the password again (the server insists too). */
export const isPrivileged = (r?: string | null) => r === 'admin' || r === 'chief_admin';

/** Roles this person may give a NEW account (mirrors the server rules; the server decides). */
export function creatableRoles(u: SessionUser | null): Role[] {
  if (!u) return [];
  const has = (p: string) => u.permissions?.includes(p);
  return ROLE_ORDER.filter((r) => (r === 'chief_admin' ? u.role === 'chief_admin' : r === 'admin' ? has('admins.create') : has('users.create')));
}
