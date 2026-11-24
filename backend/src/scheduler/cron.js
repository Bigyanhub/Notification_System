import cron from 'node-cron';
import { processDueReminders, isDispatchRunning } from '../services/dispatchEngine.js';
import { processPendingRetries, isRetryInProgress } from '../services/retryService.js';

let cronTask = null;
let isConfigured = false;

/**
 * Initializes and starts the background reminder scheduler.
 *
 * @param {Object} [options]
 * @param {string} [options.cronExpression='* * * * *'] - Cron interval (defaults to every minute)
 * @returns {import('node-cron').ScheduledTask}
 */
export function startScheduler(options = {}) {
  const pattern = options.cronExpression || '* * * * *';

  if (cronTask) {
    console.log('ℹ️  [Scheduler] Scheduler is already running.');
    return cronTask;
  }

    cronTask = cron.schedule(
    pattern,
    async () => {
      try {
        await processDueReminders();
        await processPendingRetries();
      } catch (err) {
        console.error('❌ [Scheduler] Error during scheduled dispatch/retry execution:', err);
      }
    },
    {
      timezone: 'Asia/Kathmandu',
    },
  );

  isConfigured = true;
  console.log(`⏰ [Scheduler] Background cron job initialized and started (pattern: "${pattern}")`);
  return cronTask;
}

/**
 * Stops the background scheduler and waits for any active dispatch tick to finish.
 *
 * @param {number} [timeoutMs=5000] - Max time to wait for active dispatch
 */
export async function stopScheduler(timeoutMs = 5000) {
  if (cronTask) {
    cronTask.stop();
    cronTask = null;
    console.log('🛑 [Scheduler] Cron task stopped.');
  }

  // Wait if a dispatch or retry cycle is currently running
  const startTime = Date.now();
  while ((isDispatchRunning() || isRetryInProgress()) && Date.now() - startTime < timeoutMs) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  if (isDispatchRunning() || isRetryInProgress()) {
    console.warn('⚠️ [Scheduler] Timed out waiting for in-flight dispatch/retry to complete.');
  } else {
    console.log('✅ [Scheduler] Clean shutdown confirmed.');
  }

  isConfigured = false;
}

/**
 * Returns whether the scheduler is currently active.
 */
export function isSchedulerActive() {
  return cronTask !== null;
}

/**
 * Manually executes a dispatch check immediately (useful for testing or manual triggers).
 */
export async function triggerNow(options = {}) {
  return processDueReminders(options);
}

export default {
  startScheduler,
  stopScheduler,
  isSchedulerActive,
  triggerNow,
};
