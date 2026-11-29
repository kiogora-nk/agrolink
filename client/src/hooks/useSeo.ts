import { useEffect } from 'react';
import { useLocation } from 'react-router';

const BRAND = 'BioFarm Fruits';
const SITE = (import.meta.env.VITE_SITE_URL || (typeof window !== 'undefined' ? window.location.origin : '')).replace(/\/+$/, '');
export const DEFAULT_DESCRIPTION =
  'Fresh dragon fruits and quality avocado seedlings from BioFarm Fruits, Kenya. Order online, by phone or on WhatsApp, and book practical farming training.';

function setMeta(selector: string, attr: 'content' | 'href', value: string | null, create: () => HTMLElement) {
  let el = document.head.querySelector<HTMLElement>(selector);
  if (value === null) {
    el?.remove();
    return;
  }
  if (!el) {
    el = create();
    document.head.appendChild(el);
  }
  el.setAttribute(attr, value);
}

const meta = (name: string, prop = false) => () => {
  const m = document.createElement('meta');
  m.setAttribute(prop ? 'property' : 'name', name);
  return m;
};

/**
 * Per-page <title>, description, canonical and robots while people browse.
 * Crawlers get the same tags server-side (see functions/_middleware.ts), so
 * this only has to keep the tab title and in-app navigation consistent.
 */
export function useSeo(title: string, opts: { description?: string; noindex?: boolean; canonicalQuery?: string } = {}) {
  const { pathname } = useLocation();
  useEffect(() => {
    const full = !title ? BRAND : title.includes(BRAND) ? title : `${title} | ${BRAND}`;
    document.title = full;
    const description = opts.description || DEFAULT_DESCRIPTION;
    setMeta('meta[name="description"]', 'content', description, meta('description'));
    setMeta('meta[property="og:title"]', 'content', full, meta('og:title', true));
    setMeta('meta[property="og:description"]', 'content', description, meta('og:description', true));
    if (opts.noindex) {
      setMeta('meta[name="robots"]', 'content', 'noindex, follow', meta('robots'));
      setMeta('link[rel="canonical"]', 'href', null, () => document.createElement('link'));
    } else {
      setMeta('meta[name="robots"]', 'content', null, meta('robots'));
      setMeta('link[rel="canonical"]', 'href', `${SITE}${pathname}${opts.canonicalQuery || ''}`, () => {
        const l = document.createElement('link');
        l.rel = 'canonical';
        return l;
      });
    }
  }, [title, opts.description, opts.noindex, opts.canonicalQuery, pathname]);
}
