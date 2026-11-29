/**
 * Recently viewed products, kept only in this browser (localStorage). Used
 * to personalise "Recommended for you"; nothing is stored on the server and
 * no cookie is set.
 */
const KEY = 'bf-recently-viewed';
const MAX = 12;

export function recentlyViewed(): number[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((n) => Number.isInteger(n) && n > 0).slice(0, MAX) : [];
  } catch {
    return [];
  }
}

export function rememberViewed(id: number) {
  try {
    const list = [id, ...recentlyViewed().filter((n) => n !== id)].slice(0, MAX);
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* private mode / storage full: recommendations just get less personal */
  }
}
