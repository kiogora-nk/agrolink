export const kes = (n: number | null | undefined, decimals = 0) =>
  `KES ${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;

export const num = (n: number | null | undefined, decimals = 2) =>
  Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Nov 28, 2026" (and optionally " 14:05"), in Kenya time. */
export function date(value: string | Date | null | undefined, withTime = false): string {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '-';
  // East Africa Time is UTC+3 all year (no daylight saving).
  const eat = new Date(d.getTime() + 3 * 3600 * 1000);
  const out = `${MONTHS[eat.getUTCMonth()]} ${String(eat.getUTCDate()).padStart(2, '0')}, ${eat.getUTCFullYear()}`;
  if (!withTime) return out;
  return `${out} ${String(eat.getUTCHours()).padStart(2, '0')}:${String(eat.getUTCMinutes()).padStart(2, '0')}`;
}

export const monthYear = (value: string | null | undefined) => {
  if (!value) return '-';
  const d = new Date(value);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};

export const titleCase = (s: string | null | undefined) => (s || '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
export const capitalize = (s: string | null | undefined) => (s ? s[0].toUpperCase() + s.slice(1) : '');

export const truncate = (s: string | null | undefined, n: number) => {
  const t = s || '';
  return t.length > n ? `${t.slice(0, n)}...` : t;
};

/** Kenyan number to click-to-contact links (same rules as the server). */
export function msisdn(phone?: string | null, cc = '254'): string {
  if (!phone) return '';
  let d = String(phone).replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('0')) d = cc + d.slice(1);
  else if (!d.startsWith(cc) && d.length <= 9) d = cc + d;
  return d;
}
export const waLink = (phone?: string | null, text = '') => {
  const m = msisdn(phone);
  return m ? `https://wa.me/${m}${text ? `?text=${encodeURIComponent(text)}` : ''}` : '';
};
export const telLink = (phone?: string | null) => (msisdn(phone) ? `tel:+${msisdn(phone)}` : '');
export const smsLink = (phone?: string | null, text = '') =>
  msisdn(phone) ? `sms:+${msisdn(phone)}${text ? `?body=${encodeURIComponent(text)}` : ''}` : '';
