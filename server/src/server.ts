import { createApp } from './app.js';
import { attachDbListeners, connectDb, disconnectDb } from './config/db.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { seedIfEmpty } from './services/seed.js';
import { startScheduler, stopScheduler } from './services/scheduler.js';

/**
 * Boot order matters on a free host: start listening FIRST so the health
 * check passes and pages that need no database keep working, then connect to
 * MongoDB in the background, retrying with backoff if Atlas is unreachable.
 * Database-backed requests answer 503 until the connection is up.
 */
const app = createApp();
const server = app.listen(env.PORT, () => logger.info({ port: env.PORT }, 'API listening'));
server.keepAliveTimeout = 65_000; // longer than Render's proxy idle timeout
server.headersTimeout = 66_000;

attachDbListeners();
let attempt = 0;
async function connectWithRetry(): Promise<void> {
  try {
    await connectDb();
    await seedIfEmpty().catch((err) => logger.error({ err: err.message }, 'Seed skipped'));
    startScheduler();
  } catch (err) {
    attempt++;
    const delay = Math.min(60_000, 2000 * 2 ** Math.min(attempt, 5));
    logger.error({ err: (err as Error).message, retryInMs: delay }, 'MongoDB connection failed');
    setTimeout(() => void connectWithRetry(), delay).unref();
  }
}
void connectWithRetry();

process.on('unhandledRejection', (reason) => {
  logger.error({ reason: reason instanceof Error ? reason.stack : String(reason) }, 'Unhandled promise rejection');
});
process.on('uncaughtException', (err) => {
  logger.fatal({ err: err.stack }, 'Uncaught exception - shutting down');
  shutdown(1);
});

let closing = false;
function shutdown(code = 0) {
  if (closing) return;
  closing = true;
  stopScheduler();
  server.close(() => {
    void disconnectDb().finally(() => process.exit(code));
  });
  setTimeout(() => process.exit(code), 10_000).unref();
}
process.on('SIGTERM', () => shutdown(0));
process.on('SIGINT', () => shutdown(0));
