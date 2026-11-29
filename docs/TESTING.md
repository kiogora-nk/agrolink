# Test results

Run on 2026-11-29 on the `mern-migration` branch (Windows 10, Node 24.14).
Everything below was executed; nothing is assumed from code existing.

## Automated suites
| Suite | Command | Result |
|---|---|---|
| API integration tests (in-memory MongoDB **replica set**, so transactions run) | `npm test` | **47 / 47 passed** (incl. 3 recommendation-ranking tests) |
| Server type-check | `npm --prefix server run typecheck` | passed |
| Client type-check + production build | `npm --prefix client run build` | passed |
| Dependency audit (production deps) | `npm audit --omit=dev` (server, client) | **0 vulnerabilities** |
| Browser workflows, phone 400 px (Edge) | `node e2e/run.mjs` | **25 / 25 passed**: no console errors, no failed requests, no horizontal overflow |
| Browser workflows, tablet 768 px | `WIDTH=768 node e2e/run.mjs` | **25 / 25 passed** |
| Browser workflows, desktop 1280 px | `WIDTH=1280 node e2e/run.mjs` | **25 / 25 passed** |
| Data migration rehearsal (SQLite → MongoDB, applied twice) | `node server/scripts/try-migration.mjs <db>` | verified, idempotent, on `instance/diag.db` and `instance/test_img_edit.db` |

What the API tests cover: Werkzeug scrypt + pbkdf2 password compatibility (vectors
generated independently with Python's hashlib); CSRF header and foreign-origin rejection;
registration rules (no self-assigned staff roles); suspended accounts and sign-out on
password change; single-use reset links; catalogue filters, search with regex characters,
pagination; starter reviews seeded once; **orders**: server-side pricing, a double submit
creates one order, **four buyers racing for the last unit → exactly one order and stock 0**;
receipt access control, PDF and QR; uploads to GridFS, resized to 1600 px with a 480 px
thumbnail and immutable caching; non-image and `.exe` uploads rejected; notifications
scoped to their owner; every admin and chief-admin action; monthly reports sent at most
once per month; **POS**: server pricing, stock ledger, idempotent checkout, an over-stock
cart rolls back completely, cashier can't confirm M-Pesa, void returns stock exactly once;
sitemap, robots, product JSON-LD (no rating markup, HTML-escaped), noindex on private
pages, real 404s; and empty optional form fields, which the browser run caught as a
real bug that is now fixed.

Browser workflows: home → mobile menu → search → register → order (double-tapped) →
receipt + PDF download → review → contact → training → crop AI → live climate forecast →
dashboard / profile → customer blocked from admin → logout → admin login → confirm order →
create product with photo upload → reply to message → edit site content → publish blog
post → verify a user → POS cash sale + receipt + daily summary → chief-admin console → 404.

## Recommendations
Tested end to end. Products sold in the same POS basket rank first, then products
bought by the same online customers, then the same sub-category / category, then best
sellers. Out-of-stock, unapproved and the current product are never suggested.
Personal suggestions follow the visitor's recently viewed products (kept only in their
browser) and, when signed in, their orders. The browser run checks that "Recommended
for You" (home) and "You Might Also Like" (My Orders) render.

## Performance (measured)
Lighthouse 13.6 could not record traces with the installed Chrome 158 / Edge
(`NO_NAVSTART` on every run), so its **performance score could not be produced**. Its
other categories did run:

| Page | SEO | Accessibility | Best practices |
|---|---|---|---|
| `/` | 100 | 92 | 100 |
| `/products` | 100 | 95 | 100 |
| `/product/:id` | 100 | 92 | 100 |
| `/blog` | 92 | 100 | 100 |
| `/contact` | 100 | 96 | 96 |

Core Web Vitals were measured directly instead (`e2e/vitals.mjs`): Lighthouse's mobile
profile (Slow 4G: 150 ms RTT, 1.6 Mbps; 4× CPU slowdown; 412 px viewport), cold cache,
median of 3 runs, production build served by Express on localhost.

| Page | FCP | LCP | CLS | TBT | Transferred |
|---|---|---|---|---|---|
| `/` | 1.92 s | 1.92 s | 0.080 | 62 ms | 181 KB |
| `/products` | 1.60 s | 1.90 s | 0.028 | 65 ms | 179 KB |
| `/product/:id` | 1.59 s | 2.55 s | 0.000 | 68 ms | 220 KB |
| `/blog` | 1.63 s | 1.84 s | 0.000 | 0 ms | 173 KB |
| `/contact` | 1.60 s | 2.41 s | 0.000 | 0 ms | 212 KB |

Targets: LCP < 2.5 s is met everywhere except the product page (2.55 s; re-measured after adding recommendations). Its LCP element is
the product photo, which in the test data is an un-resized external Unsplash image. With
Cloudinary configured the same photo is served resized as AVIF/WebP, which should bring it
under 2.5 s; re-measure after deployment. CLS < 0.1 is met on every page (it was 0.5–0.6
before two fixes: reserved hero tiles, and embedding the site config in the HTML).
INP was not measured (it needs real user interaction); TBT, its lab proxy, is ≤ 115 ms.

Not measured here: real-world latency on Render/Cloudflare, and Render cold starts
(up to ~1 minute after 15 idle minutes; the site shows a "waking up" notice).
Re-measure on the live URL with PageSpeed Insights after deployment.

## Not verified locally
- The Cloudflare Pages Functions (`client/functions/`) were not run in Cloudflare's
  runtime here. The same head-injection behaviour is exercised through Express's
  single-service mode, which uses the same `/api/seo/head` output.
- Real email delivery (no Brevo/Resend key here; emails were captured by the log
  provider and asserted in tests).
- Cloudinary uploads (no account here; the GridFS path was tested end to end).
- The production data migration (Neon is locked; see MIGRATION.md).
