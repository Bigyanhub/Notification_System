import { DateTime } from 'luxon';
import pool from '../config/db.js';
import { pushChannel, emailChannel, smsChannel } from '../channels/index.js';
import { INTERVAL_DAYS } from '../utils/dateEngine.js';
import { calculateNextRetry, logAttempt } from './loggerService.js';

let isRunning = false;

/**
 * Returns whether the dispatch engine is currently processing a run.
 */
export function isDispatchRunning() {
  return isRunning;
}

/**
 * High-performance indexed due query.
 * Finds all reminders that are eligible for notification dispatch right now:
 * - Status must be 'scheduled', 'active', or 'due_today'
 * - next_reminder_date is on or before today
 * - Either next_reminder_date is past (missed during downtime) OR current time >= preferred_time
 */
export async function queryDueReminders() {
  const query = `
    SELECT
      r.id,
      r.user_id,
      r.client_id,
      r.category_id,
      r.title,
      r.description,
      DATE_FORMAT(r.deadline_date, '%Y-%m-%d') AS deadline_date,
      TIME_FORMAT(r.preferred_time, '%H:%i:%s') AS preferred_time,
      r.recurrence,
      r.lead_days,
      r.re_remind_interval,
      r.channel_push,
      r.channel_email,
      r.channel_sms,
      r.notify_account_holder_copy,
      r.auto_delete_on_complete,
      r.status,
      DATE_FORMAT(r.last_reminded_at, '%Y-%m-%d %H:%i:%s') AS last_reminded_at,
      DATE_FORMAT(r.next_reminder_date, '%Y-%m-%d') AS next_reminder_date,
      r.grace_reminders_sent,
      u.full_name AS owner_name,
      u.email AS owner_email,
      u.phone AS owner_phone,
      u.is_email_channel_enabled AS owner_email_enabled,
      u.is_sms_channel_enabled AS owner_sms_enabled,
      u.timezone AS owner_timezone,
      cl.full_name AS client_name,
      cl.email AS client_email,
      cl.phone AS client_phone,
      c.name AS category_name
    FROM reminders r
    JOIN users u ON r.user_id = u.id
    LEFT JOIN users cl ON r.client_id = cl.id
    LEFT JOIN categories c ON r.category_id = c.id
    WHERE r.status IN ('scheduled', 'active', 'due_today')
      AND r.next_reminder_date <= CURRENT_DATE()
      AND (r.next_reminder_date < CURRENT_DATE() OR CURRENT_TIME() >= r.preferred_time)
    ORDER BY r.next_reminder_date ASC, r.preferred_time ASC
  `;

  const [rows] = await pool.execute(query);
  return rows;
}

/**
 * Calculates the next state (status and next_reminder_date) for a reminder after dispatch.
 *
 * @param {Object} reminder
 * @param {string} [overrideNow] - Optional ISO date for deterministic testing
 * @returns {{ nextStatus: string, nextReminderDate: string|null, graceRemindersSent: number }}
 */
export function calculateNextStateAfterDispatch(reminder, overrideNow = null) {
  const timezone = reminder.owner_timezone || 'Asia/Kathmandu';
  const today = overrideNow
    ? DateTime.fromISO(overrideNow, { zone: timezone }).startOf('day')
    : DateTime.now().setZone(timezone).startOf('day');

  const deadline = DateTime.fromISO(reminder.deadline_date, { zone: timezone }).startOf('day');
  const diffDays = Math.round(deadline.diff(today, 'days').days);

  // 1. If today is on or past the deadline:
  if (diffDays <= 0) {
    // If it fired on or after the deadline date, it transitions to overdue
    return {
      nextStatus: 'overdue',
      nextReminderDate: null,
      graceRemindersSent: (reminder.grace_reminders_sent || 0) + 1,
    };
  }

  // 2. Deadline is in the future (diffDays > 0):
  // The reminder is within its active reminder window
  const intervalDays = INTERVAL_DAYS[reminder.re_remind_interval] ?? 3;

  let nextDate;
  if (intervalDays <= 0) {
    // No re-remind interval between first alert and deadline -> next trigger is deadline day
    nextDate = deadline;
  } else {
    const candidate = today.plus({ days: intervalDays });
    nextDate = candidate > deadline ? deadline : candidate;
  }

  // If next trigger date is the deadline itself, advance status to 'due_today'
  const isNextDeadline = nextDate.equals(deadline);
  const nextStatus = isNextDeadline ? 'due_today' : 'active';

  return {
    nextStatus,
    nextReminderDate: nextDate.toISODate(),
    graceRemindersSent: 0,
  };
}

/**
 * Dispatches notifications across all configured and permitted channels for a reminder.
 *
 * @param {Object} reminder
 * @returns {Promise<Array<{ channel: string, recipient: string, success: boolean }>>}
 */
async function dispatchChannels(reminder) {
  const results = [];
  const timezone = reminder.owner_timezone || 'Asia/Kathmandu';
  const today = DateTime.now().setZone(timezone).startOf('day');
  const deadline = DateTime.fromISO(reminder.deadline_date, { zone: timezone }).startOf('day');
  const diffDays = Math.round(deadline.diff(today, 'days').days);

  // Determine messaging content
  let subject, body;
  if (diffDays <= 0) {
    subject = `URGENT: "${reminder.title}" is due TODAY!`;
    body = `Reminder: "${reminder.title}" is due today (${reminder.deadline_date}). Please complete this immediately.`;
  } else {
    subject = `Reminder: "${reminder.title}" (Due in ${diffDays} day${diffDays === 1 ? '' : 's'})`;
    body = `Upcoming reminder: "${reminder.title}" is due on ${reminder.deadline_date} (${diffDays} day${diffDays === 1 ? '' : 's'} remaining).`;
  }

  const hasClient = Boolean(reminder.client_id);

  // 1. Recipient: Client (if assigned)
  if (hasClient) {
    // Client Email (requires reminder.channel_email AND owner account permission)
    if (reminder.channel_email && reminder.owner_email_enabled && reminder.client_email) {
      const res = await emailChannel.send({
        recipient: reminder.client_email,
        subject,
        body,
        metadata: { reminderId: reminder.id, recipientUserId: reminder.client_id },
      });
      await logNotification(reminder.id, reminder.client_id, 'email', res.success, res.error);
      results.push({ channel: 'email', recipient: reminder.client_email, success: res.success });
    }

    // Client SMS (requires reminder.channel_sms AND owner account permission)
    if (reminder.channel_sms && reminder.owner_sms_enabled && reminder.client_phone) {
      const res = await smsChannel.send({
        recipient: reminder.client_phone,
        subject: 'SMS Alert',
        body,
        metadata: { reminderId: reminder.id, recipientUserId: reminder.client_id },
      });
      await logNotification(reminder.id, reminder.client_id, 'sms', res.success, res.error);
      results.push({ channel: 'sms', recipient: reminder.client_phone, success: res.success });
    }
  }

  // 2. Recipient: Account Holder / Owner
  // Dispatched if it is a personal reminder OR if notify_account_holder_copy is enabled
  const shouldNotifyOwner = !hasClient || reminder.notify_account_holder_copy;

  if (shouldNotifyOwner) {
    // Owner Push
    if (reminder.channel_push) {
      const res = await pushChannel.send({
        recipient: reminder.user_id,
        subject,
        body,
        metadata: { reminderId: reminder.id, recipientUserId: reminder.user_id },
      });
      await logNotification(reminder.id, reminder.user_id, 'push', res.success, res.error);
      results.push({ channel: 'push', recipient: `user#${reminder.user_id}`, success: res.success });
    }

    // Owner Email
    if (reminder.channel_email && reminder.owner_email_enabled && reminder.owner_email) {
      const res = await emailChannel.send({
        recipient: reminder.owner_email,
        subject: `[Copy] ${subject}`,
        body,
        metadata: { reminderId: reminder.id, recipientUserId: reminder.user_id },
      });
      await logNotification(reminder.id, reminder.user_id, 'email', res.success, res.error);
      results.push({ channel: 'email', recipient: reminder.owner_email, success: res.success });
    }

    // Owner SMS
    if (reminder.channel_sms && reminder.owner_sms_enabled && reminder.owner_phone) {
      const res = await smsChannel.send({
        recipient: reminder.owner_phone,
        subject: 'SMS Alert',
        body: `[Copy] ${body}`,
        metadata: { reminderId: reminder.id, recipientUserId: reminder.user_id },
      });
      await logNotification(reminder.id, reminder.user_id, 'sms', res.success, res.error);
      results.push({ channel: 'sms', recipient: reminder.owner_phone, success: res.success });
    }
  }

  return results;
}

/**
 * Inserts an immutable audit entry into notification_logs, scheduling retry if failed.
 */
async function logNotification(reminderId, recipientUserId, channel, success, errorMessage = null) {
  try {
    const nextRetryAt = success ? null : calculateNextRetry(1);
    await logAttempt({
      reminderId,
      recipientUserId,
      channel,
      status: success ? 'sent' : 'failed',
      errorMessage,
      attemptCount: 1,
      nextRetryAt,
    });
  } catch (err) {
    console.error('⚠️ [DispatchEngine] Failed to write notification log:', err.message);
  }
}

/**
 * Main coordinator function.
 * Queries due reminders, dispatches them, and atomically advances their state.
 * Protected by an in-memory lock to guarantee zero overlapping executions.
 *
 * @param {Object} [options]
 * @param {string} [options.overrideNow] - Optional date override for testing
 * @returns {Promise<{ processed: number, skipped: boolean }>}
 */
export async function processDueReminders(options = {}) {
  if (isRunning) {
    console.log('⏳ [DispatchEngine] Previous dispatch run is still in progress. Skipping this tick.');
    return { processed: 0, skipped: true };
  }

  isRunning = true;
  let processedCount = 0;

  try {
    const dueReminders = await queryDueReminders();

    if (dueReminders.length === 0) {
      return { processed: 0, skipped: false };
    }

    console.log(`\n⏰ [DispatchEngine] Found ${dueReminders.length} due reminder(s) to process.`);

    for (const reminder of dueReminders) {
      console.log(
        `➡️  [DispatchEngine] Processing reminder #${reminder.id}: "${reminder.title}" (current status: ${reminder.status})`,
      );

      // 1. Calculate next state
      const { nextStatus, nextReminderDate, graceRemindersSent } =
        calculateNextStateAfterDispatch(reminder, options.overrideNow);

      // 2. Dispatch notifications to active channels
      await dispatchChannels(reminder);

      // 3. Atomic database update
      await pool.execute(
        `UPDATE reminders
         SET last_reminded_at = NOW(),
             next_reminder_date = ?,
             status = ?,
             grace_reminders_sent = ?
         WHERE id = ?`,
        [nextReminderDate, nextStatus, graceRemindersSent, reminder.id],
      );

      console.log(
        `   ✅ Updated reminder #${reminder.id}: status -> "${nextStatus}", next_reminder_date -> "${nextReminderDate}"`,
      );

      processedCount++;
    }

    return { processed: processedCount, skipped: false };
  } catch (err) {
    console.error('❌ [DispatchEngine] Error processing due reminders:', err);
    throw err;
  } finally {
    isRunning = false;
  }
}

export default {
  processDueReminders,
  queryDueReminders,
  calculateNextStateAfterDispatch,
  isDispatchRunning,
};
