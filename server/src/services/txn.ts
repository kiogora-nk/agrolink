import mongoose, { type ClientSession } from 'mongoose';
import { logger } from '../config/logger.js';

let transactionsSupported: boolean | null = null;

const unsupported = (err: unknown) => {
  const e = err as { code?: number; message?: string };
  return e?.code === 20 || /Transaction numbers are only allowed|replica set/i.test(e?.message || '');
};

/**
 * Run `fn` inside a MongoDB transaction (Atlas is a replica set, so this is
 * the production path): either every write commits or none does, and
 * transient conflicts are retried by the driver.
 *
 * On a standalone server (some local setups) transactions do not exist; `fn`
 * then runs once without a session and must compensate its own partial
 * writes - callers check `session === undefined` for that.
 */
export async function withTxn<T>(fn: (session?: ClientSession) => Promise<T>): Promise<T> {
  if (transactionsSupported === false) return fn(undefined);
  const session = await mongoose.startSession();
  try {
    let out: T | undefined;
    await session.withTransaction(
      async () => {
        out = await fn(session);
      },
      { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } },
    );
    transactionsSupported = true;
    return out as T;
  } catch (err) {
    if (transactionsSupported === null && unsupported(err)) {
      transactionsSupported = false;
      logger.warn('MongoDB transactions unavailable (standalone server); using compensating writes');
      return fn(undefined);
    }
    throw err;
  } finally {
    await session.endSession();
  }
}
