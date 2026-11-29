/** Escape user input for use inside a RegExp (search boxes). */
export function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Case-insensitive "contains" matcher, safe for any input. */
export function containsRegex(s: string): RegExp {
  return new RegExp(escapeRegex(s.trim().slice(0, 100)), 'i');
}

/** Plain-text summary for <meta name="description">. */
export function metaDescription(text: string | null | undefined, limit = 158): string {
  const plain = (text || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  if (plain.length <= limit) return plain;
  const cut = plain.slice(0, limit);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > 0 ? cut.slice(0, lastSpace) : cut).replace(/[,.;:-]+$/, '') + '…';
}

export function slugBase(text: string): string {
  const base = (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base || 'post';
}

export function money(n: number | null | undefined, decimals = 2): string {
  return Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

export function titleCase(s: string | null | undefined): string {
  return (s || '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function fmtDate(d: Date | string | null | undefined, withTime = false): string {
  if (!d) return '-';
  const date = new Date(d);
  const pad = (n: number) => String(n).padStart(2, '0');
  const ymd = `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
  return withTime ? `${ymd} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}` : ymd;
}

export function maskEmail(email?: string | null): string {
  if (!email || !email.includes('@')) return email || '';
  const [local, domain] = email.split('@');
  return `${local ? local[0] : ''}***@${domain}`;
}

export const trimOrNull = (v: unknown, max?: number): string | null => {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  if (!t) return null;
  return max ? t.slice(0, max) : t;
};
