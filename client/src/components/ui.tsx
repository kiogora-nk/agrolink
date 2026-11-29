import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ApiError } from '../services/api';
import type { UserRef } from '../types';
import { imageSrc, imageSrcSet, PLACEHOLDER } from '../utils/images';
import { IconEye, IconStar, IconVerified } from './Icons';

export function Picture({
  value,
  alt,
  className = 'h-full w-full object-cover',
  sizes = '(min-width: 1024px) 25vw, (min-width: 640px) 50vw, 92vw',
  eager = false,
  size = 'thumb',
  width = 480,
  height = 360,
}: {
  value?: string | null;
  alt: string;
  className?: string;
  sizes?: string;
  eager?: boolean;
  size?: 'thumb' | 'full';
  width?: number;
  height?: number;
}) {
  const srcSet = imageSrcSet(value);
  return (
    <img
      src={imageSrc(value, size)}
      srcSet={srcSet}
      sizes={srcSet ? sizes : undefined}
      alt={alt}
      className={className}
      width={width}
      height={height}
      loading={eager ? 'eager' : 'lazy'}
      decoding={eager ? 'sync' : 'async'}
      fetchPriority={eager ? 'high' : undefined}
      onError={(e) => {
        // A dead external link shows the neutral placeholder, once.
        const img = e.currentTarget;
        if (img.dataset.failed) return;
        img.dataset.failed = '1';
        img.removeAttribute('srcset');
        img.src = PLACEHOLDER;
      }}
    />
  );
}

export function VerifiedBadge({ user }: { user?: { verified?: boolean } | null }) {
  if (!user?.verified) return null;
  return (
    <span className="inline-flex items-center align-middle text-sky-600" title="Verified member" aria-label="Verified member">
      <IconVerified />
    </span>
  );
}

export function Stars({ rating, className = 'inline-block h-4 w-4' }: { rating: number; className?: string }) {
  return (
    <span className="text-amber-500" aria-label={`${rating} out of 5 stars`}>
      {Array.from({ length: Math.max(0, Math.min(5, Math.floor(rating))) }, (_, i) => (
        <IconStar key={i} className={className} />
      ))}
    </span>
  );
}

export function Avatar({ user, size = 'h-12 w-12' }: { user?: Pick<UserRef, 'username' | 'avatar'> | null; size?: string }) {
  if (user?.avatar) {
    return <Picture value={user.avatar} alt={user.username} className={`${size} rounded-full border border-slate-200 object-cover`} width={96} height={96} />;
  }
  return (
    <span className={`${size} flex select-none items-center justify-center rounded-full bg-amber-100 font-bold text-amber-800`} aria-hidden="true">
      {(user?.username || '?').slice(0, 2).toUpperCase()}
    </span>
  );
}

export function Spinner({ label = 'Loading...' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center" role="status" aria-live="polite">
      <div className="h-10 w-10 animate-spin rounded-full border-4 border-amber-200 border-t-amber-600" />
      <p className="mt-3 text-sm font-semibold text-amber-700">{label}</p>
    </div>
  );
}

export function Skeleton({ className = 'h-4 w-full' }: { className?: string }) {
  return <div className={`animate-pulse rounded bg-slate-200 ${className}`} aria-hidden="true" />;
}

export function ErrorState({ error, onRetry, title }: { error: unknown; onRetry?: () => void; title?: string }) {
  const e = error instanceof ApiError ? error : null;
  const message = e?.message || 'Something went wrong. Please try again.';
  const heading =
    title || (e?.status === 404 ? 'Not found' : e?.status === 403 ? 'Access denied' : e?.status === 503 || e?.status === 0 ? "We'll be back shortly" : 'Something went wrong');
  return (
    <div className="mx-auto max-w-lg rounded bg-white p-8 text-center shadow-sm" role="alert">
      <h2 className="text-xl font-bold text-slate-900">{heading}</h2>
      <p className="mt-2 text-slate-600">{message}</p>
      {e?.reference && (
        <p className="mt-3 text-sm text-slate-500">
          Reference: <span className="font-mono font-semibold">{e.reference}</span>
        </p>
      )}
      <div className="mt-5 flex flex-wrap justify-center gap-3">
        {onRetry && e?.status !== 404 && e?.status !== 403 && (
          <button type="button" onClick={onRetry} className="btn-primary">
            Try again
          </button>
        )}
        <Link to="/" className="btn-outline">
          Back to Home
        </Link>
      </div>
    </div>
  );
}

export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded bg-white p-8 text-center text-slate-600 shadow-sm">
      <p>{children}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

const STATUS_STYLES: Record<string, string> = {
  pending: 'bg-yellow-100 text-yellow-800',
  confirmed: 'bg-blue-100 text-blue-800',
  delivered: 'bg-green-100 text-green-800',
  cancelled: 'bg-red-100 text-red-800',
  approved: 'bg-green-100 text-green-800',
  rejected: 'bg-red-100 text-red-800',
  completed: 'bg-slate-100 text-slate-800',
  open: 'bg-yellow-100 text-yellow-800',
  resolved: 'bg-green-100 text-green-800',
  handled: 'bg-green-100 text-green-800',
  voided: 'bg-red-100 text-red-800',
  failed: 'bg-red-100 text-red-800',
  paid: 'bg-green-100 text-green-800',
};
export function StatusBadge({ status, label }: { status: string; label?: string }) {
  return (
    <span className={`inline-block rounded px-2 py-1 text-xs font-semibold ${STATUS_STYLES[status] || 'bg-slate-100 text-slate-700'}`}>
      {label || status}
    </span>
  );
}

export function PasswordInput({ id, label, error, ...rest }: React.InputHTMLAttributes<HTMLInputElement> & { label?: string; error?: string }) {
  const [show, setShow] = useState(false);
  return (
    <div>
      {label && (
        <label htmlFor={id} className="label">
          {label}
        </label>
      )}
      <div className="relative">
        <input id={id} type={show ? 'text' : 'password'} className="input pr-11" aria-invalid={Boolean(error)} {...rest} />
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          className="absolute right-1 top-1/2 mt-0.5 -translate-y-1/2 p-2 text-slate-500 hover:text-slate-800"
          aria-label={show ? 'Hide password' : 'Show password'}
        >
          <IconEye off={show} />
        </button>
      </div>
      <FieldError message={error} />
    </div>
  );
}

export function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return <p className="mt-1 text-sm text-red-600">{message}</p>;
}

export function FormError({ error }: { error: unknown }) {
  if (!error) return null;
  const message = error instanceof ApiError ? error.message : 'Something went wrong. Please try again.';
  return (
    <div className="mb-4 rounded border border-red-300 bg-red-50 p-3 text-sm text-red-700" role="alert">
      {message}
    </div>
  );
}

export function Pagination({ page, pages, onPage, label = 'Pages' }: { page: number; pages: number; onPage: (p: number) => void; label?: string }) {
  if (pages <= 1) return null;
  return (
    <nav className="mt-6 flex flex-wrap items-center justify-center gap-3" aria-label={label}>
      <button type="button" className="btn-outline px-5 py-2.5" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </button>
      <span className="px-2 text-sm text-slate-600">
        Page {page} of {pages}
      </span>
      <button type="button" className="btn-outline px-5 py-2.5" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Next
      </button>
    </nav>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 md:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-600">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
