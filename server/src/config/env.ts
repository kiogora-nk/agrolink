import { z } from 'zod';

/**
 * Every environment variable the API reads, validated once at boot.
 *
 * A missing required secret in production stops the process with a clear
 * message instead of surfacing later as a confusing runtime failure. Secrets
 * here never reach the browser: the React client only ever sees the public
 * /api/config payload.
 */
const bool = (fallback: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? fallback : ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())));

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),

  MONGODB_URI: z.string().default('mongodb://127.0.0.1:27017/biofarm'),
  MONGODB_DB: z.string().optional(),

  JWT_SECRET: z.string().default('dev-only-change-me-dev-only-change-me'),
  // Origins allowed to call the API with credentials (comma separated). The
  // site's own origin is always allowed when SITE_URL is set.
  CORS_ORIGINS: z.string().default(''),
  SITE_URL: z.string().default('http://localhost:5173'),
  // 'lax' works for same-site setups (app on the apex domain, API on api. or
  // proxied under /api). Use 'none' only when the client and API live on
  // unrelated domains (e.g. *.pages.dev + *.onrender.com without a proxy).
  COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  // Shared secret the Cloudflare Pages proxy sends, so the API can trust the
  // CF-Connecting-IP header it forwards for rate limiting.
  PROXY_SECRET: z.string().default(''),
  SERVE_CLIENT: bool(false),
  CLIENT_DIST: z.string().default('../client/dist'),

  // Company identity (kept identical to the Flask defaults).
  COMPANY_NAME: z.string().default('BioFarm Fruits'),
  COMPANY_PHONE: z.string().default('0745395981'),
  COMPANY_PHONE_ALT: z.string().default('0746767123'),
  COMPANY_WHATSAPP: z.string().default('0745395981'),
  COMPANY_WHATSAPP_ALT: z.string().default('0746767123'),
  COMPANY_EMAIL: z.string().default('biofreshf@gmail.com'),
  COMPANY_ADDRESS: z.string().default('Nairobi, Kenya'),
  COMPANY_TIKTOK: z.string().default('https://www.tiktok.com/@dragon_fruit_012'),
  COMPANY_YOUTUBE: z.string().default('https://www.youtube.com/@bio_fresh_orchard'),
  COMPANY_FACEBOOK: z.string().default('#'),
  COMPANY_INSTAGRAM: z.string().default('#'),
  COMPANY_X: z.string().default('#'),
  COMPANY_LINKEDIN: z.string().default('#'),
  CHIEF_ADMIN_EMAIL: z.string().default(''),

  // Email. EMAIL_PROVIDER picks the transport; 'auto' uses the first one
  // configured (Gmail script, Brevo, Resend, then SMTP). Render's free tier
  // blocks outbound SMTP ports, so production on Render needs an HTTP provider.
  EMAIL_PROVIDER: z.enum(['auto', 'gmail_script', 'brevo', 'resend', 'smtp', 'log']).default('auto'),
  // M-Pesa Daraja (subscription payments). Empty = payments not available yet.
  MPESA_ENV: z.enum(['sandbox', 'production']).default('sandbox'),
  MPESA_CONSUMER_KEY: z.string().default(''),
  MPESA_CONSUMER_SECRET: z.string().default(''),
  MPESA_SHORTCODE: z.string().default(''),
  MPESA_PASSKEY: z.string().default(''),
  MPESA_TYPE: z.enum(['paybill', 'till']).default('paybill'),
  MPESA_PARTY_B: z.string().default(''),
  MPESA_CALLBACK_TOKEN: z.string().default(''),

  // Gmail over HTTPS: a Google Apps Script web app running in the shop's own
  // Gmail account (docs/gmail-script.gs). URL is the /exec deployment URL.
  GMAIL_SCRIPT_URL: z.string().default(''),
  GMAIL_SCRIPT_SECRET: z.string().default(''),
  BREVO_API_KEY: z.string().default(''),
  RESEND_API_KEY: z.string().default(''),
  MAIL_SERVER: z.string().default('smtp.gmail.com'),
  MAIL_PORT: z.coerce.number().default(587),
  MAIL_USE_TLS: bool(true),
  MAIL_USERNAME: z.string().default(''),
  MAIL_PASSWORD: z.string().default(''),
  MAIL_DEFAULT_SENDER: z.string().default(''),

  CLOUDINARY_URL: z.string().default(''),
  CLOUDINARY_CLOUD_NAME: z.string().default(''),
  CLOUDINARY_API_KEY: z.string().default(''),
  CLOUDINARY_API_SECRET: z.string().default(''),
  CLOUDINARY_FOLDER: z.string().default('biofarm'),

  GOOGLE_SITE_VERIFICATION: z.string().default(''),
  CF_BEACON_TOKEN: z.string().default(''),
  CROP_VISION_API_KEY: z.string().default(''),
  CROP_VISION_MODEL: z.string().default('claude-sonnet-5-5'),

  CRON_SECRET: z.string().default(''),
  DISABLE_SCHEDULER: bool(false),
  // Seed the starter admin/farmer accounts and catalogue on an EMPTY
  // database only. Never re-creates a deleted admin on an existing one.
  SEED_ON_EMPTY: bool(true),
  SEED_ADMIN_PASSWORD: z.string().default(''),
  LOG_LEVEL: z.string().default('info'),
});

export type Env = z.infer<typeof schema>;

function load(): Env {
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    // eslint-disable-next-line no-console
    console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
    process.exit(1);
  }
  const env = parsed.data;
  if (env.NODE_ENV === 'production') {
    const problems: string[] = [];
    if (env.JWT_SECRET.length < 32 || env.JWT_SECRET.startsWith('dev-only')) {
      problems.push('JWT_SECRET must be a random string of at least 32 characters');
    }
    if ((env.MONGODB_URI.includes('127.0.0.1') || env.MONGODB_URI.includes('localhost')) && process.env.ALLOW_LOCAL_DB !== '1') {
      problems.push('MONGODB_URI points at localhost');
    }
    if (problems.length) {
      // eslint-disable-next-line no-console
      console.error('Refusing to start in production:\n - ' + problems.join('\n - '));
      process.exit(1);
    }
  }
  return env;
}

export const env = load();
export const isProd = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';

/** Public origin for canonical links, the sitemap and emailed links. */
export function publicBaseUrl(): string {
  return env.SITE_URL.trim().replace(/\/+$/, '');
}

export function allowedOrigins(): string[] {
  const list = env.CORS_ORIGINS.split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean);
  const site = publicBaseUrl();
  if (site && !list.includes(site)) list.push(site);
  try {
    // Accept both the apex and www. form of the site.
    const u = new URL(site);
    const alt = u.hostname.startsWith('www.')
      ? `${u.protocol}//${u.hostname.slice(4)}`
      : `${u.protocol}//www.${u.hostname}`;
    if (!list.includes(alt)) list.push(alt);
  } catch {
    /* ignore malformed SITE_URL */
  }
  return list;
}
