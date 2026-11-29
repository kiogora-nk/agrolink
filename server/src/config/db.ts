import mongoose from 'mongoose';
import { env } from './env.js';
import { logger } from './logger.js';

/**
 * One shared MongoDB connection pool for the whole process.
 *
 * - The driver keeps a pool and reconnects on its own after a transient drop,
 *   so nothing here retries in a loop.
 * - serverSelectionTimeoutMS bounds how long a request waits when Atlas is
 *   unreachable: it fails fast (and the API answers 503) instead of hanging.
 * - bufferCommands is off: while disconnected a query errors immediately
 *   rather than queueing silently behind a dead connection.
 */
mongoose.set('strictQuery', true);
mongoose.set('bufferCommands', false);

let connecting: Promise<typeof mongoose> | null = null;

export function connectDb(uri = env.MONGODB_URI): Promise<typeof mongoose> {
  if (mongoose.connection.readyState === 1) return Promise.resolve(mongoose);
  if (connecting) return connecting;
  connecting = mongoose
    .connect(uri, {
      dbName: env.MONGODB_DB || undefined,
      maxPoolSize: 10,
      minPoolSize: 0,
      serverSelectionTimeoutMS: 8000,
      socketTimeoutMS: 30000,
      maxIdleTimeMS: 120000,
      retryWrites: true,
      autoIndex: true,
      appName: 'biofarm-api',
    })
    .then((m) => {
      logger.info({ host: m.connection.host, db: m.connection.name }, 'MongoDB connected');
      return m;
    })
    .finally(() => {
      connecting = null;
    });
  return connecting;
}

let listenersAttached = false;
export function attachDbListeners(): void {
  if (listenersAttached) return;
  listenersAttached = true;
  mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'));
  mongoose.connection.on('reconnected', () => logger.info('MongoDB reconnected'));
  mongoose.connection.on('error', (err) => logger.error({ err: err.message }, 'MongoDB error'));
}

export function dbReady(): boolean {
  return mongoose.connection.readyState === 1;
}

/** Cheap round trip used by /api/ready. */
export async function pingDb(timeoutMs = 2000): Promise<boolean> {
  if (!dbReady() || !mongoose.connection.db) return false;
  try {
    await Promise.race([
      mongoose.connection.db.admin().ping(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('ping timeout')), timeoutMs)),
    ]);
    return true;
  } catch {
    return false;
  }
}

export async function disconnectDb(): Promise<void> {
  await mongoose.disconnect();
}
