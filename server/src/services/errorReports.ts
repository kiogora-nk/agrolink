import crypto from 'node:crypto';
import type { Types } from 'mongoose';
import { logger } from '../config/logger.js';
import { dbReady } from '../config/db.js';
import { ErrorReport } from '../models/misc.js';
import { notifyAdmins } from './notify.js';

export function newReference(): string {
  const d = new Date();
  const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  return `ERR-${ymd}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

/**
 * Persist an error so admins can see and resolve it in the Error Console.
 * Returns the reference shown to the user, or null if logging itself failed
 * (never lets logging mask the original error).
 */
export async function logErrorReport(input: {
  path: string;
  method: string;
  errorType: string;
  detail: string;
  user?: Types.ObjectId | string | null;
  source?: 'server' | 'client';
}): Promise<string | null> {
  if (!dbReady()) return null;
  const reference = newReference();
  try {
    await ErrorReport.create({
      reference,
      path: input.path.slice(0, 300),
      method: input.method.slice(0, 10),
      errorType: input.errorType.slice(0, 120),
      detail: input.detail.slice(0, 8000),
      user: input.user || undefined,
      source: input.source || 'server',
    });
    void notifyAdmins('New error to resolve', `${input.errorType} on ${input.path} (ref ${reference}).`, 'error');
    return reference;
  } catch (err) {
    logger.error({ err: (err as Error).message }, 'Failed to persist error report');
    return null;
  }
}
