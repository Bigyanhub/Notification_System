import pool from '../config/db.js';
import { getChannel } from '../channels/index.js';
import {
  calculateNextRetry,
  logAttempt,
  MAX_RETRY_ATTEMPTS,
} from './loggerService.js';

let isRetryRunning = false;
const RETRY_BATCH_SIZE = 50;
const RETRY_CONCURRENCY = 10;

/**
 * Returns whether the retry service is actively running.
 */
export function isRetryInProgress() {
  return isRetryRunning;
}

const PENDING_RETRY_SQL = `
  SELECT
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
`;

/**
 * Queries failed notification logs that are eligible for retry:
 * - status = 'failed'
 * - attempt_count < 3
 * - next_retry_at <= UTC_TIMESTAMP()
 */
export async function queryPendingRetries() {
  const [rows] = await pool.execute(`${PENDING_RETRY_SQL} LIMIT ?`, [
    MAX_RETRY_ATTEMPTS,
    String(RETRY_BATCH_SIZE),
  ]);
  return rows;
}

/**
 * Processes all eligible failed logs using atomic SKIP LOCKED claiming and bounded concurrency.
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
    // 1. Atomic claim transaction
    const conn = await pool.getConnection();
    let pending = [];

    try {
      await conn.beginTransaction();

      const [rows] = await conn.execute(
        `${PENDING_RETRY_SQL} LIMIT ? FOR UPDATE OF nl SKIP LOCKED`,
        [MAX_RETRY_ATTEMPTS, String(RETRY_BATCH_SIZE)],
      );

      if (rows.length === 0) {
        await conn.commit();
        return { retried: 0, succeeded: 0, failed: 0, skipped: false };
      }

      const ids = rows.map((r) => r.log_id);
      const placeholders = ids.map(() => '?').join(',');
      await conn.execute(
        `UPDATE notification_logs SET next_retry_at = NULL WHERE id IN (${placeholders})`,
        ids,
      );

      await conn.commit();
      pending = rows;
    } catch (txErr) {
      await conn.rollback();
      throw txErr;
    } finally {
      conn.release();
    }

    console.log(`\n🔄 [RetryService] Claimed ${pending.length} notification(s) ready for retry.`);

    // 2. Bounded concurrent retry dispatch outside DB locks
    for (let i = 0; i < pending.length; i += RETRY_CONCURRENCY) {
      const chunk = pending.slice(i, i + RETRY_CONCURRENCY);
      await Promise.allSettled(
        chunk.map(async (item) => {
          retried++;
          const nextAttempt = item.attempt_count + 1;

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
            return;
          }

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
                deadlineDate: item.deadline_date,
                retryAttempt: nextAttempt,
              },
            });
          } catch (err) {
            dispatchResult = { success: false, error: err.message };
          }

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
        }),
      );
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
