/**
 * Small in-memory caches for public page data (one process, one worker).
 *
 * The database is far from the web server, so every query costs a long round
 * trip. Public pages (SEO head, site config, product pages) are the same for
 * every visitor, so they are kept for a short time and dropped the moment
 * something they show changes (clearPageCaches is called from every product,
 * blog and site-content write via clearSitemapCache / setContent).
 */
type Entry<T> = { at: number; value: T };
const stores = new Set<Map<string, Entry<unknown>>>();
const MAX_ENTRIES = 500;

export function ttlCache<T>(ttlMs: number) {
  const map = new Map<string, Entry<T>>();
  stores.add(map as Map<string, Entry<unknown>>);
  const inflight = new Map<string, Promise<T>>();
  return {
    async get(key: string, load: () => Promise<T>, keep: (v: T) => boolean = () => true): Promise<T> {
      const hit = map.get(key);
      if (hit && Date.now() - hit.at < ttlMs) return hit.value;
      // Many visitors at once share one database round trip.
      const running = inflight.get(key);
      if (running) return running;
      const p = load()
        .then((value) => {
          if (keep(value)) {
            if (map.size >= MAX_ENTRIES) map.delete(map.keys().next().value as string);
            map.set(key, { at: Date.now(), value });
          }
          return value;
        })
        .finally(() => inflight.delete(key));
      inflight.set(key, p);
      return p;
    },
    clear: () => map.clear(),
  };
}

export function clearPageCaches() {
  for (const s of stores) s.clear();
}
