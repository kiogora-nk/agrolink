# BioFarm Fruits

Marketplace for dragon fruits, avocado seedlings and farming training in Kenya:
online orders, crop-disease AI, climate advice, a blog, a point-of-sale till,
and admin / chief-admin consoles.

**Stack:** MongoDB · Express · React · Node.js (TypeScript throughout).
Previously Flask + Postgres; see [docs/MIGRATION.md](docs/MIGRATION.md).

```
server/   Express 5 API, Mongoose models, PDF/email/image services, tests
client/   React 19 + Vite + Tailwind 4 SPA; functions/ = Cloudflare Pages edge (proxy + SEO)
e2e/      Browser workflow test (Playwright driving Microsoft Edge / Chrome)
docs/     MIGRATION, DEPLOYMENT, SEO, TESTING
render.yaml                 API on Render (free)
.github/workflows/          CI + monthly-report cron
```

## Run it locally
Node 20.19+ (22 recommended). No MongoDB install needed.

```bash
npm run install:all
cp server/.env.example server/.env        # defaults work for local dev
npm run db          # terminal 1: local MongoDB replica set on :27018 (data in .devdb/)
npm run dev:api     # terminal 2: API on http://localhost:4000
npm run dev:web     # terminal 3: site on http://localhost:5173 (proxies /api)
```
On an empty database the first API start creates a chief admin `admin` and prints its
password in the API log (or set `SEED_ADMIN_PASSWORD` first).

To load the old Flask data: `cd server && npx tsx scripts/migrate-from-sql.ts --source sqlite:../instance/biofarm.db --apply` (see docs/MIGRATION.md).

## Tests
```bash
npm test             # 44 API integration tests on an in-memory MongoDB replica set
npm run typecheck
npm run build
# full browser run against a running build (API with SERVE_CLIENT=1):
cd e2e && npm i && BASE=http://localhost:4000 ADMIN_USER=… ADMIN_PASS=… node run.mjs
```

## Deploy
Free tier, domain is the only cost: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Useful scripts (server/)
| Command | What it does |
|---|---|
| `npx tsx scripts/migrate-from-sql.ts --source postgres [--apply]` | Copy the old Flask database (read-only) into MongoDB, with backup + verification |
| `node scripts/try-migration.mjs <file.db>` | Rehearse the migration on a SQLite file against a throwaway database |
| `npm --prefix server run init-chief -- <user> <email>` | One-time chief admin setup (refuses if one exists; see docs/RBAC.md) |
| `node scripts/dev-db.mjs` | Local MongoDB for development |

## Health checks
- `GET /api/health`: process is up (Render health check).
- `GET /api/ready`: database reachable (503 if not).
