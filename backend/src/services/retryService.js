import pool from '../config/db.js';
import { getChannel } from '../channels/index.js';
import loggerService, {
  calculateNextRetry,
  logAttempt,
  MAX_RETRY_ATTEMPTS,
} from './loggerService.js';

let isRetryRunning = false;

/**
 * Returns whether the retry service is actively running.
 */
export function isRetryInProgress() {
  return isRetryRunning;
}

/**
 * Queries failed notification logs that are eligible for retry:
 * - status = 'failed'
 * - attempt_count < 3
 * - next_retry_at <= NOW()
 */
export async function queryPendingRetries() {
  const [rows] = await pool.execute(
    `SELECT
      nl.id AS log_id,
      nl.reminder_id,
      nl.recipient_user_id,
      nl.channel,
      nl.attempt_count,
      r.title AS reminder_title,
      DATE_FORMAT(r.deadline_date, '%Y-%m-%d') AS deadline_date,
      u.full_name AS recipient_name,
      u.email AS recipient_email,
      u.phone AS recipient_phone
    FROM notification_logs nl
    JOIN reminders r ON nl.reminder_id = r.id
    JOIN users u ON nl.recipient_user_id = u.id
    WHERE nl.status = 'failed'
      AND nl.attempt_count < ?
      AND nl.next_retry_at IS NOT NULL
      AND nl.next_retry_at <= UTC_TIMESTAMP()
    ORDER BY nl.next_retry_at ASC
    LIMIT 50`,
    [MAX_RETRY_ATTEMPTS],
  );

  return rows;
}

/**
 * Processes all eligible failed logs, executing exponential backoff retries.
 * Immutable: each attempt appends a new audit record to notification_logs.
 *
 * @param {Object} [options]
 * @param {number} [options.baseDelayMinutes] - Delay override for tests
 * @returns {Promise<{ retried: number, succeeded: number, failed: number, skipped: boolean }>}
 */
export async function processPendingRetries(options = {}) {
  if (isRetryRunning) {
    console.log('⏳ [RetryService] Previous retry cycle is still running. Skipping tick.');
    return { retried: 0, succeeded: 0, failed: 0, skipped: true };
  }

  isRetryRunning = true;
  let retried = 0;
  let succeeded = 0;
  let failed = 0;

  try {
    const pending = await queryPendingRetries();

    if (pending.length === 0) {
      return { retried: 0, succeeded: 0, failed: 0, skipped: false };
    }

    console.log(`\n🔄 [RetryService] Found ${pending.length} notification(s) ready for retry.`);

    for (const item of pending) {
      retried++;
      const nextAttempt = item.attempt_count + 1;

      // 1. Clear next_retry_at on the previous log to prevent duplicate pickup
      await pool.execute(
        `UPDATE notification_logs SET next_retry_at = NULL WHERE id = ?`,
        [item.log_id],
      );

      console.log(
        `➡️  [RetryService] Retrying attempt #${nextAttempt} for reminder #${item.reminder_id} via ${item.channel} (user #${item.recipient_user_id})`,
      );

      // Determine recipient identifier based on channel
      let recipient;
      if (item.channel === 'push') {
        recipient = item.recipient_user_id;
      } else if (item.channel === 'email') {
        recipient = item.recipient_email;
      } else if (item.channel === 'sms') {
        recipient = item.recipient_phone;
      }

      if (!recipient) {
        console.warn(`⚠️ [RetryService] No recipient address found for channel ${item.channel}`);
        await logAttempt({
          reminderId: item.reminder_id,
          recipientUserId: item.recipient_user_id,
          channel: item.channel,
          status: 'failed',
          errorMessage: 'No valid recipient address configured',
          attemptCount: nextAttempt,
          nextRetryAt: null,
        });
        failed++;
        continue;
      }

      // 2. Dispatch to the channel adapter
      let dispatchResult;
      try {
        const channelAdapter = getChannel(item.channel);
        dispatchResult = await channelAdapter.send({
          recipient,
          subject: `[Retry] Reminder: "${item.reminder_title}"`,
          body: `Reminder: "${item.reminder_title}" is due on ${item.deadline_date}.`,
          metadata: {
            reminderId: item.reminder_id,
            recipientUserId: item.recipient_user_id,
            retryAttempt: nextAttempt,
          },
        });
      } catch (err) {
        dispatchResult = { success: false, error: err.message };
      }

      // 3. Record the result immutably
      if (dispatchResult.success) {
        succeeded++;
        await logAttempt({
          reminderId: item.reminder_id,
          recipientUserId: item.recipient_user_id,
          channel: item.channel,
          status: 'sent',
          errorMessage: null,
          attemptCount: nextAttempt,
          nextRetryAt: null,
        });
        console.log(`   ✅ Retry attempt #${nextAttempt} succeeded!`);
      } else {
        failed++;
        const hasMoreRetries = nextAttempt < MAX_RETRY_ATTEMPTS;
        const nextRetryTime = hasMoreRetries
          ? calculateNextRetry(nextAttempt, options.baseDelayMinutes)
          : null;

        await logAttempt({
          reminderId: item.reminder_id,
          recipientUserId: item.recipient_user_id,
          channel: item.channel,
          status: 'failed',
          errorMessage: dispatchResult.error || `Attempt #${nextAttempt} failed`,
          attemptCount: nextAttempt,
          nextRetryAt: nextRetryTime,
        });

        if (hasMoreRetries) {
          console.log(
            `   ⚠️ Retry attempt #${nextAttempt} failed. Next retry scheduled for: ${nextRetryTime}`,
          );
        } else {
          console.log(
            `   ❌ Max retry attempts (${MAX_RETRY_ATTEMPTS}) reached. Delivery marked permanently failed.`,
          );
        }
      }
    }

    return { retried, succeeded, failed, skipped: false };
  } catch (err) {
    console.error('❌ [RetryService] Error during retry processing:', err);
    throw err;
  } finally {
    isRetryRunning = false;
  }
}

export default {
  processPendingRetries,
  queryPendingRetries,
  isRetryInProgress,
};
