import { SiteContent } from '../models/misc.js';
import { clearPageCaches } from './pageCache.js';

/** Editable CMS fields (kept identical to the Flask CONTENT_FIELDS). */
export const CONTENT_FIELDS: Array<{ key: string; label: string; kind: 'text' | 'textarea' | 'image' }> = [
  { key: 'hero_tagline', label: 'Hero tagline', kind: 'text' },
  { key: 'hero_title', label: 'Hero title', kind: 'text' },
  { key: 'hero_subtitle', label: 'Hero subtitle', kind: 'textarea' },
  { key: 'hero_image_1', label: 'Hero image 1 (top left)', kind: 'image' },
  { key: 'hero_image_2', label: 'Hero image 2 (top right)', kind: 'image' },
  { key: 'hero_image_3', label: 'Hero image 3 (bottom left)', kind: 'image' },
  { key: 'hero_image_4', label: 'Hero image 4 (bottom right)', kind: 'image' },
  { key: 'about_title', label: 'About title', kind: 'text' },
  { key: 'about_body', label: 'About body', kind: 'textarea' },
  { key: 'contact_note', label: 'Contact note', kind: 'textarea' },
];

export const CONTENT_DEFAULTS: Record<string, string> = {
  hero_tagline: 'Welcome to BioFarm Fruits',
  hero_title: 'Quality Dragon Fruits & Seedlings',
  hero_subtitle: 'We offer premium dragon fruits, avocado seedlings, and expert farming training.',
  about_title: 'About BioFarm Fruits',
  about_body: 'BioFarm Fruits supplies quality dragon fruits, avocado seedlings, and hands-on farming training across Kenya.',
  contact_note: 'Reach out to us directly through phone, WhatsApp, or social media.',
};

// Tiny in-process cache: the homepage reads site copy on every visit, and it
// only changes when an admin saves the CMS form (which clears this).
let cache: { at: number; map: Record<string, string | null> } | null = null;
const TTL = 60_000;

export async function contentMap(): Promise<Record<string, string | null>> {
  if (cache && Date.now() - cache.at < TTL) return cache.map;
  const rows = await SiteContent.find({}, 'key value').lean();
  const map: Record<string, string | null> = {};
  for (const r of rows) map[r.key] = r.value ?? null;
  cache = { at: Date.now(), map };
  return map;
}

/**
 * Value of a block. A key never saved (or saved as null) falls back to the
 * default; one deliberately saved as an empty string stays empty.
 */
export function contentValue(map: Record<string, string | null>, key: string): string {
  const v = map[key];
  return v === undefined || v === null ? CONTENT_DEFAULTS[key] ?? '' : v;
}

export async function setContent(key: string, value: string): Promise<void> {
  await SiteContent.updateOne({ key }, { $set: { value } }, { upsert: true });
  cache = null;
  clearPageCaches();
}

export function clearContentCache() {
  cache = null;
}
