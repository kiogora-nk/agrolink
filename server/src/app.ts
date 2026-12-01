import fs from 'node:fs';
import path from 'node:path';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Request, type Response } from 'express';
import helmet from 'helmet';
import { allowedOrigins, env, isProd } from './config/env.js';
import { logger } from './config/logger.js';
import { loadUser } from './middleware/auth.js';
import { errorHandler, notFoundHandler } from './middleware/errors.js';
import { csrfGuard, globalLimiter } from './middleware/security.js';
import { configScript, serveUpload } from './controllers/public.controller.js';
import { api } from './routes/index.js';
import { productListPayload } from './controllers/public.controller.js';
import { productPublic } from './services/productPage.js';
import { headFor, isNoindexPath, isPrivatePath, picturePreload, preloadTag, renderHead, robotsTxt, sitemapXml } from './services/seo.js';

const embed = (key: unknown[], data: unknown) =>
  `<script type="application/json" id="bf-data">${JSON.stringify({ key, data })
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')}</script>`;

// Must match the sizes on the shop's product cards (client/src/pages/Products.tsx).
const LIST_CARD_SIZES = '(min-width: 1280px) 23vw, (min-width: 640px) 46vw, 92vw';

/**
 * The data a page would fetch first, embedded in the HTML so the browser does
 * not wait for a second round trip (React Query picks it up as initial data),
 * plus an early fetch of the first photo the visitor will see.
 */
async function pageData(pathname: string, search: string): Promise<string> {
  const m = pathname.match(/^\/product\/(\d{1,12})$/);
  if (m) {
    const pub = await productPublic(Number(m[1]));
    return pub ? embed(['product', m[1]], { ...pub.payload, myReview: null }) : '';
  }
  if (pathname === '/products') {
    const qs = new URLSearchParams(search);
    if (qs.get('search')) return ''; // searches are not shared or cached
    const category = qs.get('category') || 'all';
    const page = Math.max(1, Number(qs.get('page')) || 1);
    const list = await productListPayload({ category: category === 'all' ? undefined : category, page });
    const first = list.products[0]?.image;
    return preloadTag(picturePreload(first, LIST_CARD_SIZES, 'thumb')) + embed(['products', category, '', page], list);
  }
  return '';
}

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  // Render (and the Cloudflare proxy in front of it) terminate TLS; trust one
  // hop so req.protocol / req.ip reflect the real request.
  app.set('trust proxy', 1);
  app.set('etag', 'strong');

  app.use(
    helmet({
      // The API itself serves JSON; the CSP that matters is on the client
      // (set in client/public/_headers). This one covers the optional
      // single-service mode where Express serves the built client too.
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          'script-src': ["'self'", 'https://static.cloudflareinsights.com'],
          'img-src': ["'self'", 'data:', 'blob:', 'https:'],
          'connect-src': ["'self'", 'https://cloudflareinsights.com'],
          'style-src': ["'self'", "'unsafe-inline'"],
          'frame-ancestors': ["'none'"],
          'object-src': ["'none'"],
          'upgrade-insecure-requests': isProd ? [] : null,
        },
      },
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      hsts: isProd ? { maxAge: 31536000, includeSubDomains: false } : false,
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    }),
  );
  const origins = allowedOrigins();
  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || origins.includes(origin.replace(/\/+$/, ''))),
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      allowedHeaders: ['Content-Type', 'X-Requested-With'],
      maxAge: 600,
    }),
  );
  app.use(compression());
  app.use(express.json({ limit: '200kb' }));
  app.use(express.urlencoded({ extended: false, limit: '200kb' }));
  app.use(cookieParser());

  app.get('/robots.txt', (_req, res) => res.type('text/plain').set('Cache-Control', 'public, max-age=86400').send(robotsTxt()));
  app.get('/sitemap.xml', async (_req, res) => {
    res.type('application/xml').set('Cache-Control', 'public, max-age=3600').send(await sitemapXml());
  });
  app.get('/uploads/:filename', serveUpload);

  app.use('/api', globalLimiter, (req, res, next) => {
    // API responses are data, not documents to index.
    res.set('X-Robots-Tag', 'noindex');
    next();
  });
  app.use('/api', loadUser, csrfGuard, api);
  app.use('/api', notFoundHandler);

  if (env.SERVE_CLIENT) mountClient(app);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

/**
 * Optional single-service mode: Express also serves the built React app,
 * injecting the per-route <head> exactly like the Cloudflare Pages function.
 * Used for local production testing and as a fallback deployment.
 */
function mountClient(app: express.Express) {
  const dist = path.resolve(process.cwd(), env.CLIENT_DIST);
  const indexPath = path.join(dist, 'index.html');
  if (!fs.existsSync(indexPath)) {
    logger.warn({ dist }, 'SERVE_CLIENT is on but the client build was not found');
    return;
  }
  const template = fs.readFileSync(indexPath, 'utf8');
  app.use(
    express.static(dist, {
      index: false,
      setHeaders(res, file) {
        if (file.includes(`${path.sep}assets${path.sep}`)) res.set('Cache-Control', 'public, max-age=31536000, immutable');
        else res.set('Cache-Control', 'public, max-age=3600');
      },
    }),
  );
  // A build file that is not there (an old tab after a deploy) is a real 404,
  // never the HTML page: that would confuse the browser and could get cached.
  app.get(/^\/assets\//, (_req: Request, res: Response) => {
    res.status(404).set('Cache-Control', 'no-store').type('text/plain').send('Not found');
  });
  app.get(/^(?!\/api\/|\/uploads\/).*/, async (req: Request, res: Response) => {
    let html = template;
    let status = 200;
    try {
      // All in parallel: each may need the database.
      const [meta, config, data] = await Promise.all([
        headFor(req.path, req.url.split('?')[1] || ''),
        configScript().catch(() => ''),
        pageData(req.path, req.url.split('?')[1] || '').catch(() => ''),
      ]);
      status = meta.status;
      html = template.replace(/<!--app-head-->[\s\S]*?<!--\/app-head-->/, `<!--app-head-->${renderHead(meta)}${config}${data}<!--/app-head-->`);
    } catch (err) {
      logger.warn({ err: (err as Error).message }, 'SEO head injection skipped');
    }
    if (isNoindexPath(req.path)) res.set('X-Robots-Tag', isPrivatePath(req.path) ? 'noindex, nofollow' : 'noindex, follow');
    res.status(status).set('Cache-Control', 'no-cache').type('html').send(html);
  });
}
