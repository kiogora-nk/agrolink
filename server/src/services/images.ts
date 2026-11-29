import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import sharp, { type OutputInfo } from 'sharp';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { badRequest } from '../utils/http.js';

/**
 * Image uploads.
 *
 * Where the bytes go:
 *  - Cloudinary (free plan) when configured: stored and served from its CDN,
 *    so an image view never touches the API or the database. This is the
 *    production setup: the Flask app's images-in-Postgres design is what
 *    exhausted the Neon quota.
 *  - Otherwise MongoDB GridFS, served by GET /uploads/<file> with a one-year
 *    immutable cache (Cloudflare caches it at the edge). Fine for local
 *    development and as an outage fallback, but it counts against the 512 MB
 *    Atlas free tier, so set CLOUDINARY_URL in production.
 */
export const ALLOWED = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp']);
// Accepted but re-encoded to JPEG (or handed to Cloudinary to convert).
export const CONVERTIBLE = new Set(['heic', 'heif', 'jfif', 'tif', 'tiff', 'bmp', 'avif']);
export const MAX_DIMENSION = 1600;
export const THUMB_DIMENSION = 480;
const FULL_QUALITY = 85;
const THUMB_QUALITY = 80;
export const MAX_UPLOAD_BYTES = 16 * 1024 * 1024;

const UNREADABLE = 'That file could not be read as an image. Please upload a JPG, PNG, WEBP or GIF picture.';

type CloudConfig = { cloudName: string; apiKey: string; apiSecret: string };

export function cloudinaryConfig(): CloudConfig | null {
  const url = env.CLOUDINARY_URL.trim();
  if (url) {
    try {
      const u = new URL(url);
      if (u.protocol === 'cloudinary:' && u.hostname && u.username && u.password) {
        return {
          cloudName: u.hostname,
          apiKey: decodeURIComponent(u.username),
          apiSecret: decodeURIComponent(u.password),
        };
      }
    } catch {
      /* fall through */
    }
    return null;
  }
  if (env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET) {
    return { cloudName: env.CLOUDINARY_CLOUD_NAME, apiKey: env.CLOUDINARY_API_KEY, apiSecret: env.CLOUDINARY_API_SECRET };
  }
  return null;
}

export const cloudinaryEnabled = () => cloudinaryConfig() !== null;
const folder = () => env.CLOUDINARY_FOLDER.replace(/^\/+|\/+$/g, '') || 'biofarm';

/** Cloudinary request signature: SHA-1 of sorted k=v pairs + secret. */
export function cloudinarySign(params: Record<string, string>, secret: string): string {
  const payload = Object.keys(params)
    .sort()
    .filter((k) => params[k] !== '' && params[k] !== undefined)
    .map((k) => `${k}=${params[k]}`)
    .join('&');
  return crypto.createHash('sha1').update(payload + secret).digest('hex');
}

export async function uploadToCloudinary(data: Buffer, filename: string): Promise<string> {
  const cfg = cloudinaryConfig();
  if (!cfg) throw new Error('Cloudinary is not configured');
  const stem = filename.replace(/\.[^.]+$/, '');
  const params: Record<string, string> = { public_id: `${folder()}/${stem}`, timestamp: String(Math.floor(Date.now() / 1000)) };
  const form = new FormData();
  for (const [k, v] of Object.entries(params)) form.append(k, v);
  form.append('signature', cloudinarySign(params, cfg.apiSecret));
  form.append('api_key', cfg.apiKey);
  form.append('file', new Blob([new Uint8Array(data)]), filename);
  const res = await fetch(`https://api.cloudinary.com/v1_1/${cfg.cloudName}/image/upload`, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(30000),
  });
  const body = (await res.json().catch(() => ({}))) as { secure_url?: string; error?: { message?: string } };
  if (!res.ok || !body.secure_url) {
    throw new Error(`Cloudinary upload failed (${res.status}): ${body.error?.message || ''}`);
  }
  return body.secure_url;
}

// ------------------------------------------------------------------ GridFS
let bucket: mongoose.mongo.GridFSBucket | null = null;
export function uploadsBucket(): mongoose.mongo.GridFSBucket {
  if (!bucket || (bucket as unknown as { s: { db: unknown } }).s.db !== mongoose.connection.db) {
    if (!mongoose.connection.db) throw new Error('Database not connected');
    bucket = new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'uploads' });
  }
  return bucket;
}

export async function putGridFile(
  filename: string,
  data: Buffer,
  contentType: string,
  metadata: Record<string, unknown> = {},
): Promise<void> {
  const b = uploadsBucket();
  // Replace an existing file of the same name (migration re-runs, retries).
  const existing = await b.find({ filename }).toArray();
  await new Promise<void>((resolve, reject) => {
    const stream = b.openUploadStream(filename, { metadata: { ...metadata, contentType } });
    stream.once('finish', () => resolve());
    stream.once('error', reject);
    stream.end(data);
  });
  for (const f of existing) await b.delete(f._id).catch(() => undefined);
}

export const thumbName = (filename: string) => filename.replace(/\.[^.]+$/, '') + '.thumb.jpg';

// --------------------------------------------------------------- processing
export type Processed = {
  data: Buffer;
  ext: string;
  width?: number;
  height?: number;
  thumb?: Buffer;
  thumbWidth?: number;
};

/**
 * Shrink oversized pictures and build the card thumbnail. An image already a
 * sensible size and format is stored byte-for-byte (no quality loss); GIFs
 * pass through untouched so animations survive.
 */
export async function processImage(data: Buffer, ext: string): Promise<Processed> {
  if (ext === 'gif') return { data, ext };
  const meta = await sharp(data, { failOn: 'error' }).metadata();
  const oriented = sharp(data).rotate(); // honour EXIF orientation
  const hasAlpha = Boolean(meta.hasAlpha);
  const w = meta.autoOrient?.width ?? meta.width ?? 0;
  const h = meta.autoOrient?.height ?? meta.height ?? 0;

  const thumbPipeline = oriented
    .clone()
    .resize({ width: THUMB_DIMENSION, height: THUMB_DIMENSION, fit: 'inside', withoutEnlargement: true });
  const thumbOut = hasAlpha
    ? await thumbPipeline.png().toBuffer({ resolveWithObject: true })
    : await thumbPipeline.jpeg({ quality: THUMB_QUALITY, mozjpeg: true }).toBuffer({ resolveWithObject: true });

  const result: Processed = { data, ext, width: w, height: h, thumb: thumbOut.data, thumbWidth: thumbOut.info.width };
  const needsOrient = (meta.orientation ?? 1) > 1;
  if (Math.max(w, h) <= MAX_DIMENSION && !needsOrient) return result;

  const resized = oriented.clone().resize({
    width: MAX_DIMENSION,
    height: MAX_DIMENSION,
    fit: 'inside',
    withoutEnlargement: true,
  });
  let out: { data: Buffer; info: OutputInfo };
  if (ext === 'png' && hasAlpha) {
    out = await resized.png().toBuffer({ resolveWithObject: true });
  } else if (ext === 'webp') {
    out = await resized.webp({ quality: FULL_QUALITY }).toBuffer({ resolveWithObject: true });
    result.ext = 'webp';
  } else {
    out = await resized.flatten({ background: '#ffffff' }).jpeg({ quality: FULL_QUALITY, mozjpeg: true }).toBuffer({ resolveWithObject: true });
    result.ext = 'jpg';
  }
  result.data = out.data;
  result.width = out.info.width;
  result.height = out.info.height;
  return result;
}

const MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
};

export type SavedImage = { ref: string; filename: string; data: Buffer; mimetype: string };
export type IncomingFile = { originalname: string; buffer: Buffer; mimetype?: string; size: number };

/**
 * Validate, optimise and store one uploaded image. Returns null when no file
 * was sent; throws a 400 with a friendly message when the file is rejected.
 */
export async function saveUploadedImage(file?: IncomingFile | null): Promise<SavedImage | null> {
  if (!file || !file.originalname || !file.size) return null;
  const ext = (file.originalname.includes('.') ? file.originalname.split('.').pop()! : '').toLowerCase();
  if (!ALLOWED.has(ext) && !CONVERTIBLE.has(ext)) {
    throw badRequest(`".${ext}" files are not supported. Please upload a JPG, PNG, WEBP or GIF picture.`);
  }
  if (file.size > MAX_UPLOAD_BYTES) throw badRequest('That picture is larger than 16 MB. Please choose a smaller one.');

  let data = file.buffer;
  let workExt = ext === 'jpeg' ? 'jpg' : ext;
  let decodable = true;
  try {
    await sharp(data, { failOn: 'error' }).metadata();
  } catch {
    decodable = false;
  }

  if (!decodable) {
    // HEIC/BMP etc. that this server's image library cannot decode: Cloudinary
    // can, so hand the original over and let it deliver a web format.
    if (CONVERTIBLE.has(ext) && cloudinaryEnabled()) {
      const filename = `${crypto.randomBytes(16).toString('hex')}.${ext}`;
      const url = await uploadToCloudinary(data, filename).catch((err) => {
        logger.error({ err: err.message }, 'Cloudinary upload of convertible image failed');
        throw badRequest('That image could not be processed. Please upload a JPG or PNG instead.');
      });
      // f_jpg so the stored reference always renders, even outside srcset.
      return { ref: url.replace('/image/upload/', '/image/upload/f_jpg/'), filename, data, mimetype: 'image/jpeg' };
    }
    if (ext === 'heic' || ext === 'heif') {
      throw badRequest('This server cannot process iPhone HEIC photos yet. Please upload the photo as a JPG or PNG instead.');
    }
    throw badRequest(UNREADABLE);
  }

  if (CONVERTIBLE.has(ext)) {
    data = await sharp(data).rotate().flatten({ background: '#ffffff' }).jpeg({ quality: 90 }).toBuffer();
    workExt = 'jpg';
  }

  let processed: Processed;
  try {
    processed = await processImage(data, workExt);
  } catch (err) {
    logger.warn({ err: (err as Error).message }, 'Image optimisation skipped');
    processed = { data, ext: workExt };
  }
  const filename = `${crypto.randomBytes(16).toString('hex')}.${processed.ext}`;
  const mimetype = MIME[processed.ext] || 'image/jpeg';

  if (cloudinaryEnabled()) {
    try {
      const url = await uploadToCloudinary(processed.data, filename);
      return { ref: url, filename, data: processed.data, mimetype };
    } catch (err) {
      // Never lose an upload because Cloudinary is down: keep it in GridFS.
      logger.error({ err: (err as Error).message }, 'Cloudinary upload failed, storing in GridFS instead');
    }
  }
  await putGridFile(filename, processed.data, mimetype, { width: processed.width, height: processed.height });
  if (processed.thumb) {
    await putGridFile(thumbName(filename), processed.thumb, 'image/jpeg', { width: processed.thumbWidth, thumbOf: filename });
  }
  return { ref: `/uploads/${filename}`, filename, data: processed.data, mimetype };
}

/** Legacy local folder (development data from the Flask app). */
export const LEGACY_UPLOAD_DIR = path.resolve(process.cwd(), '..', 'uploads');
export function legacyFile(filename: string): string | null {
  const safe = path.basename(filename);
  if (safe !== filename) return null;
  const full = path.join(LEGACY_UPLOAD_DIR, safe);
  return fs.existsSync(full) ? full : null;
}
