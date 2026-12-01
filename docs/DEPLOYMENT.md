# Deployment (free tier)

Cost: the domain only. Everything else runs on free plans. Free plans have no
uptime guarantee; this setup is built to degrade politely, not to promise 24/7.

```
visitor ──► Cloudflare Pages (React site, free, global CDN, always on)
              │  /api/*  /uploads/*  /sitemap.xml  /robots.txt   (Pages Functions proxy)
              │  every page: SEO <head> injected at the edge
              ▼
            Render free web service (Express API, sleeps after 15 min idle)
              │
              ├──► MongoDB Atlas M0 (free, 512 MB)
              ├──► Cloudinary free (images + CDN)
              └──► Brevo free (email, 300/day)  ·  Open-Meteo (weather, no key)
```

Why this shape:
- **The site never sleeps.** Pages serves the app instantly from the edge. Only data calls wait if the API is waking, and the UI says "Waking up the server…" instead of a blank page.
- **Same-origin API.** Pages proxies `/api` to Render, so the login cookie is first-party: no CORS, no third-party-cookie problems on iPhones.
- **Crawlers get real tags.** The edge middleware asks the API for each page's title, description, canonical and JSON-LD, with a 2.5 s limit and a 10-minute edge cache. If the API is asleep, the page is still served at once with default tags.

## 1. MongoDB Atlas (free)
1. cloud.mongodb.com → create a free (M0) cluster. A region near your Render region keeps latency low (e.g. AWS Frankfurt).
2. Database Access → add a user with a long random password and the "Read and write to any database" role.
3. Network Access → `0.0.0.0/0` (Render's free outbound IPs aren't fixed). The password is then the protection, so make it long.
4. Connect → Drivers → copy the `mongodb+srv://` string. That is `MONGODB_URI`.

## 2. Cloudinary (free)
Dashboard → copy the "API environment variable" (`cloudinary://key:secret@cloud`). That is `CLOUDINARY_URL`.

## 3. Email: Brevo (free, 300/day)
1. brevo.com → Senders & IPs → add and verify `biofreshf@gmail.com`, or better, your domain (add the DNS records it shows: SPF/DKIM).
2. SMTP & API → API keys → create one. That is `BREVO_API_KEY`. Set `MAIL_DEFAULT_SENDER` to the verified address.

Gmail SMTP cannot work on Render's free plan: outbound ports 25, 465 and 587 are blocked there (since 26 Sep 2025). That is very likely why order emails from the current site stopped arriving.

## 4. Site + API on Render (free)
`render.yaml` deploys the **whole site** (pages and API) as one service, so the site is live after this step alone. Steps 5–6 (Cloudflare Pages, own domain) are optional upgrades; if you do step 5, set `SERVE_CLIENT=0` on Render.

1. Push this branch to GitHub. In Render, New → Blueprint, pick the repo and the `mern-migration` branch. It reads `render.yaml`.
2. Fill the `sync: false` values: `MONGODB_URI`, `CLOUDINARY_URL`, `SITE_URL` (the `https://<service>.onrender.com` address Render shows; change it when the domain is ready), and for email `BREVO_API_KEY`, `MAIL_DEFAULT_SENDER`, `CHIEF_ADMIN_EMAIL`. Leave the others empty.
3. After the first deploy, open `https://<service>.onrender.com/api/ready`. It should return `{"status":"ready","database":"up"}`. Then open the bare address: the site.
4. Copy the generated `PROXY_SECRET` and `CRON_SECRET` values for the next steps.

The old Flask service on Render can stay up until DNS is switched; it is not used by the new site.

## 5. Site on Cloudflare Pages (free)
1. Cloudflare → Workers & Pages → Create → Pages → connect the repo.
2. Build settings: root directory `client`, build command `npm run build`, output `dist`.
3. Environment variables (Production): `API_ORIGIN=https://<service>.onrender.com`, `PROXY_SECRET=<same as Render>`, `VITE_SITE_URL=https://biofarmfruits.co.ke`, `NODE_VERSION=22`.
4. Deploy, then open `https://<project>.pages.dev/api/ready` through the proxy.

## 6. Domain + HTTPS
1. Add the domain to Cloudflare (free plan) and change the nameservers at your registrar to the two Cloudflare shows.
2. Pages project → Custom domains → add `biofarmfruits.co.ke` and `www.biofarmfruits.co.ke`. Cloudflare creates the DNS records and the certificate. The middleware 301-redirects `www` to the apex.
3. SSL/TLS → "Full (strict)"; enable "Always Use HTTPS".
4. Optional API subdomain: not needed with the proxy. If you want one, add `api.biofarmfruits.co.ke` as a custom domain on the Render service, set `VITE_API_URL` on Pages and `CORS_ORIGINS` on Render.

## 7. Data migration
Follow `docs/MIGRATION.md` §3 once Neon is reachable. Until then the new database
holds only the seed data. On the first boot of an empty database the log prints the
generated chief-admin password (user `admin`). Change it after logging in, or run
`npm --prefix server run init-chief -- <user> <email>` (only when no active chief admin exists; see docs/RBAC.md).

## 8. Monthly reports
GitHub → repo Settings → Secrets → Actions: `API_URL=https://biofarmfruits.co.ke`,
`CRON_SECRET=<same as Render>`. `.github/workflows/monthly-reports.yml` runs on the 1st.
The API also catches up on its own the next time it is awake, and never sends a month twice.

## 9. Search Console / analytics
- Google Search Console → add the domain property (DNS TXT record in Cloudflare), or URL-prefix with `GOOGLE_SITE_VERIFICATION` on Render. Submit `https://biofarmfruits.co.ke/sitemap.xml`.
- Cloudflare Web Analytics (cookieless, free) → copy the token to `CF_BEACON_TOKEN` on Render.

## Free-tier limits to know
| Service | Limit | Effect |
|---|---|---|
| Render free | sleeps after 15 min idle; ~1 min to wake; 750 h/month | First data request after a quiet spell is slow; the site shows a notice. Pinging to keep it awake is discouraged by Render and uses the hours. |
| Atlas M0 | 512 MB storage, 500 connections, ~100 ops/s, no automatic backups | Plenty for this shop. Keep images on Cloudinary; take `mongodump` backups (MIGRATION.md §4). |
| Cloudflare Pages | 100,000 Functions requests/day | Each page view is 1 + its API calls. Fine at this traffic; watch the dashboard if traffic grows. |
| Brevo | 300 emails/day | Order confirmations + admin alerts; monthly statements for >250 customers would need spreading over days. |
| Cloudinary | ~25 credits/month | Thousands of product images and views. |

## Rollback
Main still contains the Flask app. To roll back, point DNS (or the Pages proxy's
`API_ORIGIN`) back at the old Render service. The new API reads Werkzeug password
hashes and writes new ones in the same scrypt format, so accounts created or
changed meanwhile would also verify in Flask. Their data, however, lives only in MongoDB.
