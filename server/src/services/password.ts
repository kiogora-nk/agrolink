import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(crypto.scrypt) as (
  password: crypto.BinaryLike,
  salt: crypto.BinaryLike,
  keylen: number,
  options: crypto.ScryptOptions,
) => Promise<Buffer>;
const pbkdf2Async = promisify(crypto.pbkdf2);

/**
 * Password hashing compatible with the Flask app's Werkzeug hashes, so every
 * existing account keeps its password after the migration.
 *
 * Werkzeug formats (method$salt$hexdigest):
 *   scrypt:32768:8:1$<salt>$<hex>          (Werkzeug >= 3.0 default)
 *   pbkdf2:sha256:600000$<salt>$<hex>      (Werkzeug 2.x default)
 * The salt is used as UTF-8 text, exactly as Werkzeug does.
 *
 * New hashes are written in the same scrypt format (N=32768, r=8, p=1), which
 * keeps one format across old and new accounts and stays verifiable by the
 * old app during a rollback.
 */
const SCRYPT_N = 32768;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;
const SALT_CHARS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

function genSalt(length = 16): string {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) out += SALT_CHARS[bytes[i] % SALT_CHARS.length];
  return out;
}

function scryptOptions(n: number, r: number, p: number): crypto.ScryptOptions {
  // maxmem must cover 128 * N * r * p bytes (plus headroom).
  return { N: n, r, p, maxmem: 128 * n * r * p + 16 * 1024 * 1024 };
}

export async function hashPassword(password: string): Promise<string> {
  const salt = genSalt();
  const key = await scryptAsync(password, salt, SCRYPT_KEYLEN, scryptOptions(SCRYPT_N, SCRYPT_R, SCRYPT_P));
  return `scrypt:${SCRYPT_N}:${SCRYPT_R}:${SCRYPT_P}$${salt}$${key.toString('hex')}`;
}

export async function verifyPassword(password: string, stored?: string | null): Promise<boolean> {
  if (!stored || typeof password !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 3) return false;
  const [method, salt, hex] = parts;
  let expected: Buffer;
  try {
    expected = Buffer.from(hex, 'hex');
  } catch {
    return false;
  }
  if (!expected.length) return false;
  let actual: Buffer;
  try {
    if (method.startsWith('scrypt')) {
      const [, n = '32768', r = '8', p = '1'] = method.split(':');
      actual = await scryptAsync(password, salt, expected.length, scryptOptions(+n, +r, +p));
    } else if (method.startsWith('pbkdf2')) {
      const [, digest = 'sha256', iterations = '600000'] = method.split(':');
      actual = await pbkdf2Async(password, salt, +iterations, expected.length, digest);
    } else {
      return false;
    }
  } catch {
    return false;
  }
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

/** True when a stored hash should be upgraded to the current parameters. */
export function needsRehash(stored?: string | null): boolean {
  return !stored || !stored.startsWith(`scrypt:${SCRYPT_N}:${SCRYPT_R}:${SCRYPT_P}$`);
}

export function randomToken(bytes = 24): string {
  return crypto.randomBytes(bytes).toString('base64url');
}
