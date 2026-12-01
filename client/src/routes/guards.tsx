import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { ErrorState, Spinner } from '../components/ui';
import { useMe } from '../hooks/data';
import { ApiError } from '../services/api';
import type { SessionUser } from '../types';

type Check = (u: SessionUser) => boolean;

/** Signed-in (and optionally role) gate. The API enforces the same rules. */
export function Guard({ children, check, deny = 'You do not have permission to view this page.' }: { children: ReactNode; check?: Check; deny?: string }) {
  const { user, loading, error } = useMe();
  const loc = useLocation();
  if (loading) return <Spinner />;
  if (error && !user) return <ErrorState error={error} onRetry={() => window.location.reload()} />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  if (check && !check(user)) return <ErrorState error={new ApiError(403, deny)} />;
  return <>{children}</>;
}

/** Page needs ANY ONE of these permissions. */
export const perm = (...perms: string[]): Check => (u) => perms.some((p) => u.permissions?.includes(p));
export const isAdmin: Check = (u) => u.can.admin;
export const isChief: Check = (u) => u.can.chief;
export const canPos: Check = (u) => u.can.pos;
export const canManagePos: Check = (u) => u.can.managePos;
export const canManageProducts: Check = (u) => u.can.manageProducts;
