import { env, publicBaseUrl } from '../config/env.js';
import { BlogPost } from '../models/misc.js';
import { Product } from '../models/Product.js';
import { metaDescription, titleCase } from '../utils/text.js';
import { company, socialLinks } from './company.js';
import { contentMap, contentValue } from './content.js';
import { cloudinaryConfig } from './images.js';
import { clearPageCaches, ttlCache } from './pageCache.js';

/**
 * Server-side <head> for crawlers and link previews.
 *
 * The React app sets the same tags while people browse, but social crawlers
 * (WhatsApp, Facebook, X) never run JavaScript, and Google indexes faster when
 * the first HTML already carries the right title, description, canonical and
 * structured data. The Cloudflare Pages function (or Express, when it serves
 * the client) fetches /api/seo/head?path=... and injects the result.
 */
export const PRIVATE_PREFIXES = [
  '/admin', '/chief-admin', '/pos', '/dashboard', '/my-orders', '/profile', '/notifications',
  '/order/', '/upload-product', '/report-issue', '/api/', '/reset-password',
];
export const NOINDEX_PREFIXES = ['/login', '/register', '/forgot-password', '/u/'];

export type HeadMeta = {
  title: string;
  description: string;
  canonical: string;
  robots?: string;
  ogType: 'website' | 'product' | 'article';
  ogImage?: string;
  jsonLd: unknown[];
  status: number;
  // The page's main photo, fetched as soon as the HTML arrives.
  preloadImage?: { href: string; srcset?: string; sizes?: string };
};

/**
 * Same URLs the browser builds for <Picture size="full"> (client/src/utils/
 * images.ts), so the early fetch is reused instead of downloading twice.
 */
const CLOUD = /^https:\/\/res\.cloudinary\.com\/([^/]+)\/image\/upload\/(.+)$/;
export function picturePreload(value: string | null | undefined, sizes: string, size: 'thumb' | 'full' = 'full'): HeadMeta['preloadImage'] {
  const v = (value || '').trim();
  if (!v) return undefined;
  const m = v.match(CLOUD);
  const own = cloudinaryConfig()?.cloudName;
  if (m && own && m[1] === own) {
    const rest = m[2].replace(/^f_jpg\//, '');
    const at = (w: number) => `https://res.cloudinary.com/${m[1]}/image/upload/c_limit,w_${w},f_auto,q_auto/${rest}`;
    return { href: at(size === 'thumb' ? 480 : 1600), srcset: [480, 960, 1600].map((w) => `${at(w)} ${w}w`).join(', '), sizes };
  }
  if (/^https?:/.test(v)) return { href: v };
  if (v.startsWith('/uploads/')) return { href: v, srcset: `${v}?size=thumb 480w, ${v} 1600w`, sizes };
  return undefined;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const jsonLd = (data: unknown) =>
  JSON.stringify(data).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');

export function absoluteUrl(pathOrUrl?: string | null): string {
  if (!pathOrUrl) return '';
  if (/^https?:\/\//.test(pathOrUrl)) return pathOrUrl;
  return publicBaseUrl() + (pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`);
}

/** Largest sensible delivery size for social previews of our Cloudinary images. */
function previewImage(image?: string | null): string {
  if (!image) return '';
  const m = image.match(/^https:\/\/res\.cloudinary\.com\/([^/]+)\/image\/upload\/(.+)$/);
  if (m) return `https://res.cloudinary.com/${m[1]}/image/upload/c_limit,w_1200,f_jpg,q_auto/${m[2].replace(/^f_jpg\//, '')}`;
  return absoluteUrl(image);
}

export function withBrand(title: string): string {
  const brand = company().name;
  if (!title) return brand;
  return title.includes(brand) ? title : `${title} | ${brand}`;
}

export function organizationLd() {
  const c = company();
  const base = publicBaseUrl();
  const social = Object.entries(socialLinks())
    .filter(([k, v]) => v && !k.startsWith('whatsapp'))
    .map(([, v]) => v);
  return {
    '@type': 'Organization',
    '@id': `${base}/#organization`,
    name: c.name,
    url: `${base}/`,
    email: c.email,
    telephone: c.phone,
    logo: `${base}/logo.jpg`,
    address: { '@type': 'PostalAddress', addressLocality: c.address.split(',')[0].trim(), addressCountry: 'KE' },
    ...(social.length ? { sameAs: social } : {}),
  };
}

function canonicalFor(path: string, query: URLSearchParams): string {
  const keep: string[] = [];
  const category = query.get('category');
  const page = query.get('page');
  if (category && category !== 'all') keep.push(`category=${encodeURIComponent(category)}`);
  if (page && page !== '1' && /^\d+$/.test(page)) keep.push(`page=${page}`);
  return publicBaseUrl() + path + (keep.length ? `?${keep.join('&')}` : '');
}

export const isPrivatePath = (p: string) => PRIVATE_PREFIXES.some((x) => p.startsWith(x));
export const isNoindexPath = (p: string) => isPrivatePath(p) || NOINDEX_PREFIXES.some((x) => p.startsWith(x));

const DEFAULT_DESCRIPTION = () =>
  `Fresh dragon fruits and quality avocado seedlings from ${company().name}, Kenya. Order online, by phone or on WhatsApp, and book practical farming training.`;

const STATIC: Record<string, { title: string; description: () => string }> = {
  '/training': {
    title: 'Book Farming Training',
    description: () =>
      `Book a hands-on training session with ${company().name} on growing dragon fruits and avocados in Kenya: planting, care and best practices.`,
  },
  '/contact': {
    title: 'Contact Us',
    description: () => {
      const c = company();
      return `Contact ${c.name} in ${c.address}. Call ${c.phone}, WhatsApp ${c.whatsapp} or email ${c.email} to order or ask a question.`;
    },
  },
  '/disease-detection': {
    title: 'AI Crop Disease Detection',
    description: () =>
      `Describe your crop's symptoms or upload a photo for a likely diagnosis and suggested treatment, free from ${company().name}.`,
  },
  '/climate': {
    title: 'Climate Intelligence',
    description: () => 'Check the weather forecast for your farm and see how the conditions suit dragon fruit and avocado growing.',
  },
  '/blog': {
    title: 'Farming Blog & News',
    description: () => `Practical guides and news on growing dragon fruit and avocado in Kenya, from the ${company().name} team.`,
  },
  '/login': { title: 'Login', description: DEFAULT_DESCRIPTION },
  '/register': { title: 'Create Account', description: DEFAULT_DESCRIPTION },
  '/forgot-password': { title: 'Forgot Password', description: DEFAULT_DESCRIPTION },
};

// Public heads are the same for every visitor: keep them 5 minutes (cleared on any content change).
const headCache = ttlCache<HeadMeta>(5 * 60_000);
export function headFor(rawPath: string, search = ''): Promise<HeadMeta> {
  return headCache.get(`${rawPath}?${search}`, () => buildHead(rawPath, search), (m) => m.status === 200);
}

async function buildHead(rawPath: string, search = ''): Promise<HeadMeta> {
  const path = ('/' + rawPath.replace(/^\/+/, '')).replace(/\/+$/, '') || '/';
  const query = new URLSearchParams(search);
  const base = publicBaseUrl();
  const org = organizationLd();
  const meta: HeadMeta = {
    title: withBrand(''),
    description: DEFAULT_DESCRIPTION(),
    canonical: canonicalFor(path, query),
    ogType: 'website',
    ogImage: `${base}/logo.jpg`,
    jsonLd: [],
    status: 200,
  };
  if (isNoindexPath(path)) meta.robots = isPrivatePath(path) ? 'noindex, nofollow' : 'noindex, follow';

  if (path === '/') {
    const content = await contentMap();
    const subtitle = contentValue(content, 'hero_subtitle');
    const c = company();
    meta.title = withBrand('Dragon Fruits & Avocado Seedlings in Kenya');
    if (subtitle) meta.description = metaDescription(`${subtitle} Order online, by phone or on WhatsApp from ${c.name}, ${c.address}.`);
    meta.jsonLd = [
      {
        '@context': 'https://schema.org',
        '@graph': [org, { '@type': 'WebSite', '@id': `${base}/#website`, url: `${base}/`, name: c.name, publisher: { '@id': `${base}/#organization` } }],
      },
    ];
    return meta;
  }

  if (path === '/products') {
    const category = query.get('category');
    const page = Number(query.get('page') || 1);
    const pageSuffix = page > 1 ? ` (page ${page})` : '';
    if (category && category !== 'all') {
      meta.title = withBrand(`${titleCase(category)} for Sale${pageSuffix}`);
      meta.description = `Buy ${category} from ${company().name} in Kenya. See prices in KES and stock, then order online or on WhatsApp.`;
    } else {
      meta.title = withBrand(`Shop Dragon Fruits, Avocado Seedlings & More${pageSuffix}`);
      meta.description = `Browse dragon fruits, avocado seedlings and other produce from ${company().name}, Kenya, with prices in KES. Order online or on WhatsApp.`;
    }
    if (query.get('search')) meta.robots = 'noindex, follow';
    meta.jsonLd = [
      {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: `${base}/` },
          { '@type': 'ListItem', position: 2, name: 'Products', item: `${base}/products` },
        ],
      },
    ];
    return meta;
  }

  const productMatch = path.match(/^\/product\/(\d{1,12})$/);
  if (productMatch) {
    const p = await Product.findOne({ num: Number(productMatch[1]), status: 'approved' })
      .select('num name description price category image stock updatedAt')
      .lean();
    if (!p) {
      meta.status = 404;
      meta.title = withBrand('Page Not Found');
      meta.robots = 'noindex, follow';
      return meta;
    }
    const name = p.name;
    const cat = p.category && !name.toLowerCase().includes(p.category.toLowerCase()) ? ` - ${titleCase(p.category)}` : '';
    meta.title = withBrand(`${name}${cat}`);
    meta.description = metaDescription(`${p.description || name} KES ${Math.round(p.price || 0).toLocaleString('en-US')} from ${company().name}, Kenya.`);
    meta.ogType = 'product';
    const img = previewImage(p.image);
    if (img) meta.ogImage = img;
    // Must match the sizes on the product photo in client/src/pages/ProductDetail.tsx.
    meta.preloadImage = picturePreload(p.image, '(min-width: 768px) 45vw, 92vw');
    // Deliberately no aggregateRating/review: starter reviews are not from
    // customers, and Google forbids marking up reviews a business wrote.
    const product: Record<string, unknown> = {
      '@type': 'Product',
      name,
      description: metaDescription(p.description || name, 500),
      sku: `BF-${p.num}`,
      brand: { '@type': 'Brand', name: company().name },
      offers: {
        '@type': 'Offer',
        url: meta.canonical,
        priceCurrency: 'KES',
        price: (p.price || 0).toFixed(2),
        availability: (p.stock || 0) > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
        itemCondition: 'https://schema.org/NewCondition',
        seller: { '@id': `${base}/#organization` },
      },
      ...(p.category ? { category: p.category } : {}),
      ...(img ? { image: [img] } : {}),
    };
    meta.jsonLd = [
      {
        '@context': 'https://schema.org',
        '@graph': [
          org,
          product,
          {
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: 'Home', item: `${base}/` },
              { '@type': 'ListItem', position: 2, name: 'Products', item: `${base}/products` },
              { '@type': 'ListItem', position: 3, name, item: meta.canonical },
            ],
          },
        ],
      },
    ];
    return meta;
  }

  const blogMatch = path.match(/^\/blog\/([^/]{1,220})$/);
  if (blogMatch) {
    let slug = blogMatch[1];
    try {
      slug = decodeURIComponent(slug);
    } catch {
      /* keep raw */
    }
    const post = await BlogPost.findOne({ slug, published: true }).select('title slug body image createdAt updatedAt').lean();
    if (!post) {
      meta.status = 404;
      meta.title = withBrand('Page Not Found');
      meta.robots = 'noindex, follow';
      return meta;
    }
    const summary = metaDescription(post.body || '');
    meta.title = withBrand(post.title);
    meta.description =
      summary.length >= 70 ? summary : metaDescription(`${post.title}${summary ? `: ${summary}` : ''} From the ${company().name} blog.`);
    meta.ogType = 'article';
    const img = previewImage(post.image);
    if (img) meta.ogImage = img;
    meta.jsonLd = [
      {
        '@context': 'https://schema.org',
        '@graph': [
          org,
          {
            '@type': 'BlogPosting',
            headline: post.title.slice(0, 110),
            description: metaDescription(post.body || post.title),
            mainEntityOfPage: meta.canonical,
            datePublished: post.createdAt ? new Date(post.createdAt).toISOString() : undefined,
            dateModified: new Date(post.updatedAt || post.createdAt || Date.now()).toISOString(),
            author: { '@type': 'Organization', name: company().name, url: `${base}/` },
            publisher: { '@id': `${base}/#organization` },
            ...(img ? { image: [img] } : {}),
          },
          {
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: 'Home', item: `${base}/` },
              { '@type': 'ListItem', position: 2, name: 'Blog', item: `${base}/blog` },
              { '@type': 'ListItem', position: 3, name: post.title, item: meta.canonical },
            ],
          },
        ],
      },
    ];
    return meta;
  }

  const known = STATIC[path];
  if (known) {
    meta.title = withBrand(known.title);
    meta.description = known.description();
    return meta;
  }
  if (path.startsWith('/u/')) {
    meta.title = withBrand(decodeURIComponent(path.slice(3)).slice(0, 80));
    return meta;
  }
  if (!isPrivatePath(path)) {
    meta.status = 404;
    meta.title = withBrand('Page Not Found');
    meta.robots = 'noindex, follow';
  }
  return meta;
}

export function preloadTag(p: HeadMeta['preloadImage']): string {
  if (!p) return '';
  return `<link rel="preload" as="image" href="${esc(p.href)}"${p.srcset ? ` imagesrcset="${esc(p.srcset)}" imagesizes="${esc(p.sizes || '')}"` : ''} fetchpriority="high">`;
}

export function renderHead(meta: HeadMeta): string {
  const c = company();
  const tags = [
    `<title>${esc(meta.title)}</title>`,
    `<meta name="description" content="${esc(meta.description)}">`,
    meta.robots ? `<meta name="robots" content="${esc(meta.robots)}">` : `<link rel="canonical" href="${esc(meta.canonical)}">`,
    preloadTag(meta.preloadImage),
    `<meta property="og:site_name" content="${esc(c.name)}">`,
    `<meta property="og:type" content="${meta.ogType}">`,
    `<meta property="og:title" content="${esc(meta.title)}">`,
    `<meta property="og:description" content="${esc(meta.description)}">`,
    `<meta property="og:url" content="${esc(meta.canonical)}">`,
    `<meta property="og:locale" content="en_KE">`,
    meta.ogImage ? `<meta property="og:image" content="${esc(meta.ogImage)}">` : '',
    `<meta name="twitter:card" content="${meta.ogType === 'website' ? 'summary' : 'summary_large_image'}">`,
    env.GOOGLE_SITE_VERIFICATION ? `<meta name="google-site-verification" content="${esc(env.GOOGLE_SITE_VERIFICATION)}">` : '',
    ...meta.jsonLd.map((d) => `<script type="application/ld+json">${jsonLd(d)}</script>`),
  ];
  return tags.filter(Boolean).join('\n    ');
}

// ---------------------------------------------------------------- sitemap
let sitemapCache: { at: number; xml: string } | null = null;
const SITEMAP_TTL = 3600_000;

export async function sitemapXml(): Promise<string> {
  if (sitemapCache && Date.now() - sitemapCache.at < SITEMAP_TTL) return sitemapCache.xml;
  const base = publicBaseUrl();
  const xmlEsc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const day = (d?: Date | null) => (d ? new Date(d).toISOString().slice(0, 10) : null);
  const entries: Array<[string, string | null]> = ['/', '/products', '/blog', '/training', '/climate', '/disease-detection', '/contact'].map(
    (p) => [`${base}${p}`, null],
  );
  const [products, posts, categories] = await Promise.all([
    Product.find({ status: 'approved' }, 'num updatedAt').sort({ num: 1 }).lean(),
    BlogPost.find({ published: true }, 'slug updatedAt').sort({ num: 1 }).lean(),
    Product.distinct('category', { status: 'approved' }),
  ]);
  for (const c of categories.filter(Boolean).sort()) entries.push([`${base}/products?category=${encodeURIComponent(String(c))}`, null]);
  for (const p of products) entries.push([`${base}/product/${p.num}`, day(p.updatedAt)]);
  for (const b of posts) entries.push([`${base}/blog/${encodeURIComponent(b.slug)}`, day(b.updatedAt)]);
  const body = entries.map(([loc, lm]) => `<url><loc>${xmlEsc(loc)}</loc>${lm ? `<lastmod>${lm}</lastmod>` : ''}</url>`).join('');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${body}</urlset>\n`;
  sitemapCache = { at: Date.now(), xml };
  return xml;
}

export function clearSitemapCache() {
  sitemapCache = null;
  clearPageCaches();
}

export function robotsTxt(): string {
  const lines = ['User-agent: *', ...PRIVATE_PREFIXES.map((p) => `Disallow: ${p}`), '', `Sitemap: ${publicBaseUrl()}/sitemap.xml`, ''];
  return lines.join('\n');
}
