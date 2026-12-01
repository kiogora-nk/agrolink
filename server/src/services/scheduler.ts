import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { dbReady } from '../config/db.js';
import { previousMonthRange, sendMonthlyReports } from '../controllers/chief.controller.js';
import { JobRun } from '../models/misc.js';
import { subscriptionTick } from './subscriptions.js';

/**
 * Monthly reports without a cron daemon.
 *
 * On Render's free tier the service sleeps when idle, so a fixed 07:23 timer
 * on the 1st cannot be relied on. Instead, once an hour while the process is
 * awake (and shortly after every boot), it checks whether last month's
 * reports have gone out and sends them if not. A JobRun row keyed by month
 * makes it impossible to send twice, whichever trigger fires first - this,
 * the chief admin's button, or the optional external cron (CRON_SECRET).
 */
let timer: NodeJS.Timeout | null = null;

async function tick() {
  if (!dbReady()) return;
  await subscriptionTick();
  const now = new Date();
  // Same hour-of-day guard as before: not before 07:00 UTC on the 1st.
  if (now.getUTCDate() === 1 && now.getUTCHours() < 7) return;
  const { key } = previousMonthRange(now);
  if (await JobRun.exists({ _id: `monthly-reports:${key}` })) return;
  try {
    await sendMonthlyReports(false);
  } catch (err) {
    logger.error({ err: (err as Error).message }, 'Scheduled monthly reports failed');
  }
}

export function startScheduler() {
  if (env.DISABLE_SCHEDULER || timer) return;
  setTimeout(() => void tick(), 60_000).unref();
  timer = setInterval(() => void tick(), 60 * 60 * 1000);
  timer.unref();
  logger.info('Monthly report scheduler started (hourly catch-up check)');
}

export function stopScheduler() {
  if (timer) clearInterval(timer);
  timer = null;
}
