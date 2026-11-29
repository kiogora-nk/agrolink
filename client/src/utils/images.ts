import { API_BASE } from '../services/api';

export const PLACEHOLDER = '/placeholder.svg';
const CLOUD = /^https:\/\/res\.cloudinary\.com\/([^/]+)\/image\/upload\/(.+)$/;
const WIDTHS = [480, 960, 1600];

let cloudName = '';
export const setCloudName = (name: string) => {
  cloudName = name;
};

function cloudVariant(url: string, width: number): string {
  const m = url.match(CLOUD);
  // Only transform images on our own account (someone else's quota otherwise).
  if (!m || !cloudName || m[1] !== cloudName) return url;
  const rest = m[2].replace(/^f_jpg\//, '');
  return `https://res.cloudinary.com/${m[1]}/image/upload/c_limit,w_${width},f_auto,q_auto/${rest}`;
}

/**
 * Resolve any stored image value into an <img src>: Cloudinary URLs get a
 * resized AVIF/WebP variant, /uploads/<file> and legacy bare filenames go to
 * the API, other URLs pass through, and empty values show the placeholder.
 */
export function imageSrc(value: string | null | undefined, size: 'thumb' | 'full' = 'thumb'): string {
  const v = (value || '').trim();
  if (!v) return PLACEHOLDER;
  if (CLOUD.test(v)) return cloudVariant(v, size === 'thumb' ? 480 : 1600);
  if (/^(https?:|data:|blob:)/.test(v)) return v;
  if (v.startsWith('/uploads/')) return `${API_BASE}${v}${size === 'thumb' ? '?size=thumb' : ''}`;
  if (v.startsWith('/')) return v;
  if (!v.includes('/') && !v.includes(' ')) return `${API_BASE}/uploads/${v}${size === 'thumb' ? '?size=thumb' : ''}`;
  return PLACEHOLDER;
}

export function imageSrcSet(value: string | null | undefined): string | undefined {
  const v = (value || '').trim();
  if (CLOUD.test(v) && cloudVariant(v, 480) !== v) return WIDTHS.map((w) => `${cloudVariant(v, w)} ${w}w`).join(', ');
  if (v.startsWith('/uploads/')) return `${API_BASE}${v}?size=thumb 480w, ${API_BASE}${v} 1600w`;
  return undefined;
}
