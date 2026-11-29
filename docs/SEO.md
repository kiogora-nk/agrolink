# SEO

## What is implemented
- **Per-page `<title>`, meta description, canonical, Open Graph and Twitter tags.** They are injected server-side at the edge (`client/functions/_middleware.js` → `GET /api/seo/head`), so Google and link previews (WhatsApp, Facebook, X) see them without running JavaScript. The React app keeps them in sync during in-app navigation (`useSeo`).
- **Structured data (JSON-LD):** Organization + WebSite on the home page; Product + Offer (price in KES, stock availability) + BreadcrumbList on product pages; BlogPosting + BreadcrumbList on posts. Rating markup is deliberately absent: the starter reviews are not from customers, and Google's guidelines forbid marking up reviews a business wrote itself.
- **`/sitemap.xml`** (home, static pages, category pages, every approved product, every published post, with `lastmod`), cached for 1 hour. **`/robots.txt`** disallows account, admin and POS areas and points at the sitemap.
- **Indexing control:** private areas send `X-Robots-Tag: noindex, nofollow`; login/register/profile pages and search-result URLs are `noindex, follow`. Missing products and posts return a real **404**, not a 200 "soft 404". Canonical URLs keep only `category` and `page`, so search and tracking parameters can't create duplicates. `www` 301-redirects to the apex.
- **Stable URLs:** `/product/<id>` and `/blog/<slug>` are unchanged from the Flask site, so existing rankings and links carry over.
- **Semantic HTML:** one `<h1>` per page, landmarks, breadcrumbs, labelled forms, alt text on every product image, a skip link.
- **Speed** (a ranking signal): see `docs/TESTING.md` for measured numbers.

## Before launch checklist
1. `SITE_URL` on Render and `VITE_SITE_URL` on Pages = `https://biofarmfruits.co.ke`.
2. Verify the domain in Google Search Console; submit the sitemap; use URL Inspection on the home page and one product page.
3. Google Business Profile for BioFarm Fruits (Nairobi), with the same name, phone and website as the site. For local "near me" searches this matters more than anything on the site itself.
4. Re-upload the 8 product photos lost in October 2026. Product pages without real photos rank and convert worse.

## Who the site can realistically rank for
BioFarm sells produce and seedlings in Kenya, priced in KES, with local delivery.
Buying-intent searches from the US, UK, Canada, Australia, New Zealand or Ireland can't
turn into orders, so product pages should target **Kenya**. Those markets are reachable
through **informational content**: growing guides that answer questions people ask
everywhere, which also builds the topical authority that helps the Kenyan product
pages rank.

No search-volume or CPC figures are given here: none were measured, and made-up
numbers would mislead. Use Search Console's Performance report after launch, plus
Google Keyword Planner (free with a Google Ads account) for volumes, and let real
impressions decide where to invest.

### Product / category pages (Kenya, transactional)
Phrase titles and first paragraphs the way buyers search:
- dragon fruit seedlings Kenya / dragon fruit cuttings for sale Nairobi
- Hass avocado seedlings Kenya / grafted Hass avocado seedlings price
- buy dragon fruit Nairobi / red / white / purple dragon fruit Kenya
- avocado seedlings near me (needs the Google Business Profile)

Each product description should state: variety, size/age (for seedlings), price per unit
or kg, delivery areas and how to order. Thin one-line descriptions are the main on-page
weakness of the current catalogue.

### Blog (informational; Kenya first, also global)
Useful, specific articles. Each one should link to the relevant products and to `/training`:
- How to grow dragon fruit in Kenya: climate, spacing, posts, first harvest timeline
- Dragon fruit stem canker / anthracnose: symptoms and treatment (pairs with Crop AI)
- Hass vs Fuerte avocado: which to plant, yields, market
- Grafted avocado seedling care for the first 12 months
- Dragon fruit pollination by hand (why fruit drops)
- Costs and returns of a quarter-acre dragon fruit orchard (use your real figures)

Practical guides like these also rank in English-speaking markets abroad, because they
answer questions growers everywhere ask (for example "dragon fruit not flowering",
"how often to water dragon fruit"). Write from real experience on your farm: photos,
numbers, mistakes. Google rewards first-hand experience, and it can't be copied.

### What not to do
No doorway pages per town, no keyword-stuffed text, no AI-spun duplicates. These are
the patterns Google's spam policies demote.
