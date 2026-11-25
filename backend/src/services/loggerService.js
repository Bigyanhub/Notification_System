import { DateTime } from 'luxon';
import pool from '../config/db.js';

export const MAX_RETRY_ATTEMPTS = 3;
export const BASE_RETRY_DELAY_MINUTES = 1;

/**
 * Calculates the next retry timestamp using exponential backoff:
 * Delay = baseDelay * 2^(attempt - 1)
 *
 * Attempt 1 failure -> +1 min delay
 * Attempt 2 failure -> +2 min delay
 * Attempt 3 failure -> null (permanent failure, capped at 3)
 *
 * @param {number} attemptCount - The attempt count that just failed (1, 2, or 3)
 * @param {number} [baseDelayMinutes=1]
 * @param {string|DateTime|null} [fromDate=null]
 * @returns {string|null} - 'YYYY-MM-DD HH:mm:ss' or null
 */
export function calculateNextRetry(attemptCount, baseDelayMinutes = BASE_RETRY_DELAY_MINUTES, fromDate = null) {
  if (attemptCount >= MAX_RETRY_ATTEMPTS) {
    return null;
  }

  const delayMinutes = baseDelayMinutes * Math.pow(2, attemptCount - 1);
  const base = fromDate
    ? (DateTime.isDateTime(fromDate) ? fromDate : DateTime.fromISO(fromDate))
    : DateTime.utc();

  return base.plus({ minutes: delayMinutes }).toFormat('yyyy-MM-dd HH:mm:ss');
}

/**
 * Appends an immutable audit log entry into notification_logs.
 *
 * @param {Object} params
 * @param {number} params.reminderId
 * @param {number} params.recipientUserId
 * @param {'push'|'email'|'sms'} params.channel
 * @param {'pending'|'sent'|'failed'} params.status
 * @param {string|null} [params.errorMessage=null]
 * @param {number} [params.attemptCount=1]
 * @param {string|null} [params.nextRetryAt=null]
 * @returns {Promise<number>} - Inserted log ID
 */
export async function logAttempt({
  reminderId,
  recipientUserId,
  channel,
  status,
  errorMessage = null,
  attemptCount = 1,
  nextRetryAt = null,
}) {
  const [result] = await pool.execute(
    `INSERT INTO notification_logs (
      reminder_id, recipient_user_id, channel, status, error_message, attempt_count, next_retry_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      reminderId,
      recipientUserId,
      channel,
      status,
      errorMessage,
      attemptCount,
      nextRetryAt,
    ],
  );

  return result.insertId;
}

/**
 * Queries delivery logs scoped to the authenticated user.
 *
 * @param {Object} params
 * @param {number} params.userId
 * @param {number} [params.page=1]
 * @param {number} [params.limit=20]
 * @param {string} [params.channel]
 * @param {string} [params.status]
 * @returns {Promise<{ logs: Array, total: number, page: number, limit: number }>}
 */
export async function getUserLogs({ userId, page = 1, limit = 20, channel, status }) {
  const offset = (Math.max(1, page) - 1) * limit;
  const conditions = ['(r.user_id = ? OR nl.recipient_user_id = ?)'];
  const params = [userId, userId];

  if (channel) {
    conditions.push('nl.channel = ?');
    params.push(channel);
  }

  if (status) {
    conditions.push('nl.status = ?');
    params.push(status);
  }

  const whereClause = conditions.join(' AND ');

  // Count total matching logs
  const [countRows] = await pool.execute(
    `SELECT COUNT(*) AS total
     FROM notification_logs nl
     JOIN reminders r ON nl.reminder_id = r.id
     WHERE ${whereClause}`,
    params,
  );
  const total = countRows[0].total;

  // Query paginated rows
  const [logs] = await pool.execute(
    `SELECT
      nl.id,
      nl.reminder_id,
      nl.recipient_user_id,
      nl.channel,
      nl.status,
      nl.error_message,
      nl.attempt_count,
      DATE_FORMAT(nl.next_retry_at, '%Y-%m-%d %H:%i:%s') AS next_retry_at,
      DATE_FORMAT(nl.sent_at, '%Y-%m-%d %H:%i:%s') AS sent_at,
      r.title AS reminder_title,
      u.full_name AS recipient_name,
      u.email AS recipient_email
     FROM notification_logs nl
     JOIN reminders r ON nl.reminder_id = r.id
     JOIN users u ON nl.recipient_user_id = u.id
     WHERE ${whereClause}
     ORDER BY nl.sent_at DESC
     LIMIT ? OFFSET ?`,
    [...params, String(limit), String(offset)],
  );

  return {
    logs,
    total,
    page,
    limit,
  };
}

export default {
  calculateNextRetry,
  logAttempt,
  getUserLogs,
  MAX_RETRY_ATTEMPTS,
  BASE_RETRY_DELAY_MINUTES,
};
