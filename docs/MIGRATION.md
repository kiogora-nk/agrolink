# Flask → MERN migration

Status as of 2026-11-29: the MERN stack is built and verified locally (44 API
integration tests and 24 browser workflows passing). **Production data has not
been migrated yet**, because the old Neon database is locked ("exceeded the
quota"). Section 3 is the runbook for when it unlocks.

## 1. What replaced what

| Before (Flask) | After (MERN) |
|---|---|
| Flask 2.3 monolith, `app.py` (4,500 lines) | Express 5 + TypeScript API in `server/` (controllers, routes, services, models, validators) |
| Jinja templates + precompiled Tailwind | React 19 + Vite + Tailwind 4 SPA in `client/`, one lazy chunk per page |
| SQLAlchemy + Neon Postgres | Mongoose 9 + MongoDB Atlas (free M0) |
| Flask-Login session cookie | Signed JWT in an httpOnly, SameSite=Lax cookie, revocable via `tokenVersion` |
| Flask-WTF CSRF tokens | SameSite cookie + required `X-Requested-With` header + Origin check |
| Flask-Talisman | Helmet (API) + `_headers` CSP (Cloudflare Pages) |
| Flask-Limiter (in-memory) | express-rate-limit (real client IP from Cloudflare via `PROXY_SECRET`) |
| Flask-Mail over Gmail SMTP | Brevo / Resend over HTTPS (Render free blocks SMTP); SMTP kept for local use |
| reportlab PDFs + `qrcode` | pdfkit + `qrcode` (same receipt / statement / system report content) |
| Pillow + pillow-heif | sharp (HEIC handed to Cloudinary, which converts it) |
| Images as bytes in Postgres | Cloudinary (free) when configured, otherwise MongoDB GridFS |
| APScheduler in-process | Hourly catch-up check + GitHub Actions cron, guarded so a month is sent once |
| Gunicorn on Render | Node on Render free plan (API only); site on Cloudflare Pages free |
| `crop_ai.py` Naive Bayes | Same trained model JSON, scored identically in `server/src/services/cropAi.ts` |
| `climate_service.py` | `server/src/services/climate.ts` (Open-Meteo, same advice rules) |

The old Python code is removed from this branch. It still exists on `main` and in
git history, and production keeps running it until this branch is deployed.

## 2. Feature checklist (every old route → new home)

Legend: ✅ ported and covered by an automated test (API integration test and/or browser run) · ✔ ported, exercised manually in the browser run only.

### Public
| Old route | New page / API | |
|---|---|---|
| `/` home (hero, featured, latest, testimonials, CMS copy) | `/` · `GET /api/home`, `/api/config` | ✅ |
| `/products` (search, category, pagination) | `/products` · `GET /api/products` | ✅ |
| `/product/<id>` (+ views, starter reviews, related, order form) | `/product/:id` (same numeric ids) · `GET /api/products/:id` | ✅ |
| `POST /product/<id>/review` | `POST /api/products/:id/reviews` | ✅ |
| `/training` | `/training` · `POST /api/training` | ✅ |
| `/contact` (+ admin email + in-app alert) | `/contact` · `POST /api/contact` | ✅ |
| `/disease-detection` (+ optional photo, recent scans) | `/disease-detection` · `POST /api/disease-detection` | ✅ |
| `/climate`, `/api/climate` | `/climate` · `GET /api/climate` (the old page was broken: it read fields the API never returned; rebuilt) | ✅ |
| `/blog`, `/blog/<slug>` | `/blog`, `/blog/:slug` | ✅ |
| `/u/<username>` (badge, batch no., products, reviews) | `/u/:username` · `GET /api/users/:username` | ✔ |
| `/robots.txt`, `/sitemap.xml` | same URLs (proxied to the API) | ✅ |
| `/uploads/<file>` (+ `?size=thumb`) | same URL, served from GridFS / legacy folder | ✅ |

### Accounts
| Old | New | |
|---|---|---|
| `/register` (phone required, buyer/farmer only) | `/register` · `POST /api/auth/register` | ✅ |
| `/login` (username or email), `/logout` | `/login` · `POST /api/auth/login`, `/logout` | ✅ |
| `/forgot-password` (email / phone), `/reset-password/<token>` | same pages · `/api/auth/forgot-password`, `/reset-password` (links are now single-use) | ✅ |
| `/request-admin-reset` | "Request Admin Help" · `POST /api/auth/admin-reset-request` | ✅ |
| `/dashboard`, `/my-orders`, `/profile`, `/change-password` | same pages · `/api/dashboard`, `/api/orders/mine`, `PATCH /api/profile`, `/api/auth/change-password` | ✅ |
| `/place-order/<id>` (no overselling, no double orders) | Order form · `POST /api/orders` (transaction + unique token) | ✅ incl. concurrency |
| `/order/<id>/receipt`, `/download-receipt` (QR, PDF) | `/order/:id/receipt` · `GET /api/orders/:id`, `/receipt.pdf` | ✅ |
| `/notifications` (+ read, read-all, delete; scoped to owner) | `/notifications` + header bell | ✅ |
| `/upload-product` (farmer → pending, admin → live) | `/upload-product` · `POST /api/products` | ✅ |
| `/report-issue/<ref>` | error screen note · `POST /api/report-issue/:ref` | ✅ |

### Admin / chief admin / POS
| Old | New | |
|---|---|---|
| `/admin/dashboard` | `/admin` | ✅ |
| `/admin/messages`, reply, read, delete | `/admin/messages`, `/admin/messages/:id` | ✅ |
| `/admin/products`, new, edit, approve, reject, delete | `/admin/products…` | ✅ |
| `/admin/orders` (search, counts, status + customer email) | `/admin/orders` (now paginated) | ✅ |
| `/admin/users`, suspend, message (email / WhatsApp link) | `/admin/users`, `/admin/users/:id/message` | ✅ |
| `/admin/notify` | `/admin/notify` | ✅ |
| `/admin/reset-requests` + generate link | `/admin/reset-requests` | ✅ |
| `/admin/errors` + resolve (notifies user) | `/admin/errors` (now also records React crashes) | ✅ |
| `/admin/training` | `/admin/training` | ✔ |
| `/admin/cms` (text + 4 hero images) | `/admin/cms` | ✅ |
| `/admin/blog` CRUD | `/admin/blog…` | ✅ |
| `/chief-admin/dashboard` | `/chief-admin` | ✔ |
| role, verify, batch number (unique, chief admins only) | buttons on `/admin/users` | ✅ |
| `/chief-admin/create-admin` (now also offers "cashier") | `/chief-admin/create-admin` | ✅ |
| `/chief-admin/test-email` | `/chief-admin/test-email` | ✔ |
| `/admin/reports/send-now`, `/admin/reports/preview` | buttons on `/chief-admin` | ✅ |
| monthly report scheduler | hourly catch-up + `.github/workflows/monthly-reports.yml` | ✅ |
| `/pos`, checkout (server pricing, conditional stock, idempotent) | `/pos` · `POST /api/pos/checkout` (transaction) | ✅ |
| `/pos/sales`, receipt, M-Pesa confirm / fail, void, summary | `/pos/sales`, `/pos/sale/:id/receipt`, `/pos/summary` | ✅ |

### Deliberate changes
- **Templates with no route were not ported** (chat, cart, marketplace, inquiries, about, terms, subscribe, search_results, seller_orders, edit_profile, user_detail, product_detail_backup). No live page used them.
- **The "block right-click / copy / F12" script was dropped.** It stopped customers copying order numbers and M-Pesa codes, and it cannot stop anyone determined. It is easy to re-add if you want it.
- **Passwords:** new accounts and password changes need 8+ characters (was: no minimum / 6). Existing passwords keep working: old Werkzeug hashes (scrypt and pbkdf2) are verified as-is.
- **No default `admin / Admin@2025` account.** The Flask app re-created it on every boot if it was missing. Now it is seeded only into an empty database, with a random password printed to the log (or `SEED_ADMIN_PASSWORD`). `server/scripts/init-chief.ts` sets up the first chief admin (see docs/RBAC.md).
- **Deleting a product no longer breaks its orders.** Orders and sales keep a name and price snapshot.
- **Product images pasted as `http://` are upgraded to `https://`**, so browsers don't block them as mixed content.

## 3. Production data migration runbook

The script only ever **reads** the old database. It writes a full JSON backup
(including every stored image file) to `backups/` first, is a dry run unless
`--apply` is given, and is safe to re-run.

```bash
cd server
# 1. Dry run against Neon (once the quota resets or the plan is changed)
SOURCE_DATABASE_URL='postgresql://…-pooler…/neondb?sslmode=require' \
MONGODB_URI='mongodb+srv://…atlas…' MONGODB_DB=biofarm \
CLOUDINARY_URL='cloudinary://…' \
npx tsx scripts/migrate-from-sql.ts --source postgres

# 2. Read the "Will write" counts and notes, then apply
… npx tsx scripts/migrate-from-sql.ts --source postgres --apply
# Every line must say OK; it ends with "Migration complete and verified."
```

What it maps:
- **IDs.** Products, orders, POS sales and blog posts keep their old numbers, so `/product/12`, receipt numbers and Google's indexed URLs don't change. Counters continue from the highest old id.
- **Users.** Kept with their password hashes unchanged, so nobody has to reset. Emails are lower-cased; case-only duplicates are reported and kept apart.
- **Sale items** are embedded in their sale. The stock ledger, reviews (duplicate user+product pairs collapse to the newest), notifications, contact messages, training requests, disease scans, CMS content, error reports and reset requests are all carried over.
- **Images.** Stored image bytes go to Cloudinary (or GridFS) and the references are rewritten. Images whose bytes were already lost before migration are listed. The 8 production photos lost to Render's ephemeral disk in October 2026 cannot be recovered and need re-uploading.

Rehearsal on local data (this was run, and passed, on `instance/diag.db` and `instance/test_img_edit.db`):

```bash
node scripts/try-migration.mjs ../instance/diag.db   # dry run, apply, apply again, counts
```

## 4. Backups

- **Before migrating:** the script's `backups/sql-<timestamp>/` folder (JSON per table + image files). Keep it somewhere safe; it is gitignored on purpose because it holds personal data.
- **MongoDB Atlas free tier has no automatic backups.** Take one regularly:
  `mongodump --uri "$MONGODB_URI" --gzip --archive=biofarm-$(date +%F).gz`
  (MongoDB Database Tools, free). Restore with `mongorestore --uri … --gzip --archive=…`.
- **Cloudinary** keeps the original of every image.
