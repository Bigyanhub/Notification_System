import { DateTime } from 'luxon';
import pool from '../config/db.js';
import { pushChannel, emailChannel, smsChannel } from '../channels/index.js';
import { advanceRecurrence, INTERVAL_DAYS } from '../utils/dateEngine.js';
import { calculateNextRetry, logAttempt } from './loggerService.js';

let isRunning = false;

/**
 * Returns whether the dispatch engine is currently processing a run.
 */
export function isDispatchRunning() {
  return isRunning;
}

/**
 * Resolves the "current" DateTime in the given user's timezone.
 * Supports optional overrideNow (ISO date or ISO timestamp) for deterministic tests.
 */
function resolveUserNow(timezone = 'Asia/Kathmandu', overrideNow = null) {
  if (!overrideNow) {
    return DateTime.now().setZone(timezone);
  }
  const str = String(overrideNow).trim();
  const parsed = DateTime.fromISO(str, { zone: timezone });
  return parsed.isValid ? parsed : DateTime.now().setZone(timezone);
}

/**
 * Determines whether a candidate reminder row is due right now in its owner's timezone.
 */
export function isReminderDueForOwner(reminder, overrideNow = null) {
  if (!reminder.next_reminder_date) return false;

  const timezone = reminder.owner_timezone || 'Asia/Kathmandu';
  const userNow = resolveUserNow(timezone, overrideNow);
  const localDate = userNow.toISODate();
  const localTime = userNow.toFormat('HH:mm:ss');
  const preferredTime = reminder.preferred_time || '09:00:00';

  if (reminder.next_reminder_date < localDate) {
    return true;
  }

  if (reminder.next_reminder_date === localDate) {
    // If test explicitly supplied a date-only override ('YYYY-MM-DD'), skip time-of-day check
    const isDateOnlyOverride =
      overrideNow !== null && String(overrideNow).trim().length === 10;
    return isDateOnlyOverride || localTime >= preferredTime;
  }

  return false;
}

/**
 * High-performance indexed due query + user-timezone evaluation.
 * Uses SQL index range scan (covering all timezones up to UTC+14),
 * then evaluates each candidate's exact preferred_time in its owner's IANA timezone via Luxon.
 *
 * @param {string|null} [overrideNow=null] - Optional ISO timestamp/date for deterministic tests
 */
export async function queryDueReminders(overrideNow = null) {
  const dateFilter = overrideNow
    ? 'r.next_reminder_date IS NOT NULL'
    : 'r.next_reminder_date IS NOT NULL AND r.next_reminder_date <= DATE_ADD(UTC_DATE(), INTERVAL 1 DAY)';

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
    WHERE r.status IN ('scheduled', 'active', 'due_today', 'overdue')
      AND u.status != 'suspended'
      AND ${dateFilter}
    ORDER BY r.next_reminder_date ASC, r.preferred_time ASC
  `;

  const [candidates] = await pool.execute(query);
  return candidates.filter((row) => isReminderDueForOwner(row, overrideNow));
}

/**
 * Calculates the next state (status, next_reminder_date, grace_reminders_sent, and optional nextDeadlineDate)
 * for a reminder after dispatch.
 *
 * Lifecycle rules:
 * - Before deadline (diffDays > 0): advances by re_remind_interval capped at deadline ('active' or 'due_today').
 * - On deadline day (diffDays === 0):
 *     - 'daily' recurrence rolls directly to next day.
 *     - Others enter 'overdue' grace period scheduled for tomorrow (grace_reminders_sent = 0).
 * - Overdue (diffDays < 0):
 *     - Recurring: sends up to 3-day grace alerts, then auto-rolls deadline to next cycle.
 *     - One-time ('none'): sends up to 2 grace alerts, then stops (nextReminderDate = null).
 *
 * @param {Object} reminder
 * @param {string|null} [overrideNow] - Optional ISO date/timestamp for deterministic testing
 * @returns {{ nextStatus: string, nextReminderDate: string|null, graceRemindersSent: number, nextDeadlineDate?: string }}
 */
export function calculateNextStateAfterDispatch(reminder, overrideNow = null) {
  const timezone = reminder.owner_timezone || 'Asia/Kathmandu';
  const today = resolveUserNow(timezone, overrideNow).startOf('day');
  const deadline = DateTime.fromISO(reminder.deadline_date, { zone: timezone }).startOf('day');
  const diffDays = Math.round(deadline.diff(today, 'days').days);
  const recurrence = reminder.recurrence || 'none';

  // 1. Deadline is still in the future (diffDays > 0)
  if (diffDays > 0) {
    const intervalDays = INTERVAL_DAYS[reminder.re_remind_interval] ?? 3;

    let nextDate;
    if (intervalDays <= 0) {
      nextDate = deadline;
    } else {
      const candidate = today.plus({ days: intervalDays });
      nextDate = candidate > deadline ? deadline : candidate;
    }

    const isNextDeadline = nextDate.equals(deadline);
    return {
      nextStatus: isNextDeadline ? 'due_today' : 'active',
      nextReminderDate: nextDate.toISODate(),
      graceRemindersSent: 0,
    };
  }

  // 2. Daily recurring reminder due today or past due rolls straight to next day
  if (recurrence === 'daily') {
    const rolled = advanceRecurrence({
      deadlineDate: today.toISODate(),
      recurrence: 'daily',
      leadDays: reminder.lead_days,
      reRemindInterval: reminder.re_remind_interval,
      preferredTime: reminder.preferred_time,
      timezone,
      now: today.toISODate(),
    });
    return {
      nextStatus: rolled.status,
      nextReminderDate: rolled.nextReminderDate,
      nextDeadlineDate: rolled.deadlineDate,
      graceRemindersSent: 0,
    };
  }

  // 3. Today is exact deadline day (diffDays === 0):
  // Urgent "Due Today" alert just sent -> enter overdue grace window starting tomorrow.
  if (diffDays === 0) {
    return {
      nextStatus: 'overdue',
      nextReminderDate: today.plus({ days: 1 }).toISODate(),
      graceRemindersSent: 0,
    };
  }

  // 4. Already overdue (diffDays < 0): grace reminder just fired
  const sentCount = (reminder.grace_reminders_sent || 0) + 1;
  const overdueDays = Math.abs(diffDays);

  if (recurrence !== 'none') {
    // Recurring reminders get a 3-day grace period, then auto-roll to next cycle
    if (overdueDays < 3 && sentCount < 3) {
      return {
        nextStatus: 'overdue',
        nextReminderDate: today.plus({ days: 1 }).toISODate(),
        graceRemindersSent: sentCount,
      };
    }

    // Advance recurrence forward until the new deadline is after today
    let rolledDeadline = reminder.deadline_date;
    let rolled = null;
    for (let i = 0; i < 60; i++) {
      rolled = advanceRecurrence({
        deadlineDate: rolledDeadline,
        recurrence,
        leadDays: reminder.lead_days,
        reRemindInterval: reminder.re_remind_interval,
        preferredTime: reminder.preferred_time,
        timezone,
        now: today.toISODate(),
      });
      if (!rolled) break;
      rolledDeadline = rolled.deadlineDate;
      if (DateTime.fromISO(rolledDeadline, { zone: timezone }).startOf('day') > today) {
        break;
      }
    }

    if (rolled) {
      return {
        nextStatus: rolled.status,
        nextReminderDate: rolled.nextReminderDate,
        nextDeadlineDate: rolled.deadlineDate,
        graceRemindersSent: 0,
      };
    }
  }

  // One-time reminder ('none'): 2 grace alerts, then auto-stops
  const hasMoreOneTimeGrace = sentCount < 2;
  return {
    nextStatus: 'overdue',
    nextReminderDate: hasMoreOneTimeGrace ? today.plus({ days: 1 }).toISODate() : null,
    graceRemindersSent: sentCount,
  };
}

/**
 * Dispatches notifications across all configured and permitted channels for a reminder.
 *
 * @param {Object} reminder
 * @param {string|null} [overrideNow=null]
 * @returns {Promise<Array<{ channel: string, recipient: string, success: boolean }>>}
 */
async function dispatchChannels(reminder, overrideNow = null) {
  const results = [];
  const timezone = reminder.owner_timezone || 'Asia/Kathmandu';
  const today = resolveUserNow(timezone, overrideNow).startOf('day');
  const deadline = DateTime.fromISO(reminder.deadline_date, { zone: timezone }).startOf('day');
  const diffDays = Math.round(deadline.diff(today, 'days').days);

  let subject;
  let body;
  if (diffDays < 0) {
    const overdueDays = Math.abs(diffDays);
    subject = `OVERDUE (${overdueDays}d): "${reminder.title}"`;
    body = `Overdue notice: "${reminder.title}" was due on ${reminder.deadline_date} (${overdueDays} day${overdueDays === 1 ? '' : 's'} overdue). Please resolve or complete it.`;
  } else if (diffDays === 0) {
    subject = `URGENT: "${reminder.title}" is due TODAY!`;
    body = `Reminder: "${reminder.title}" is due today (${reminder.deadline_date}). Please complete this immediately.`;
  } else {
    subject = `Reminder: "${reminder.title}" (Due in ${diffDays} day${diffDays === 1 ? '' : 's'})`;
    body = `Upcoming reminder: "${reminder.title}" is due on ${reminder.deadline_date} (${diffDays} day${diffDays === 1 ? '' : 's'} remaining).`;
  }

  const baseMetadata = {
    reminderId: reminder.id,
    deadlineDate: reminder.deadline_date,
    categoryName: reminder.category_name || null,
  };

  const hasClient = Boolean(reminder.client_id);

  // 1. Recipient: Client (if assigned)
  if (hasClient) {
    if (reminder.channel_email && reminder.owner_email_enabled && reminder.client_email) {
      const res = await emailChannel.send({
        recipient: reminder.client_email,
        subject,
        body,
        metadata: { ...baseMetadata, recipientUserId: reminder.client_id },
      });
      await logNotification(reminder.id, reminder.client_id, 'email', res.success, res.error);
      results.push({ channel: 'email', recipient: reminder.client_email, success: res.success });
    }

    if (reminder.channel_sms && reminder.owner_sms_enabled && reminder.client_phone) {
      const res = await smsChannel.send({
        recipient: reminder.client_phone,
        subject: 'SMS Alert',
        body,
        metadata: { ...baseMetadata, recipientUserId: reminder.client_id },
      });
      await logNotification(reminder.id, reminder.client_id, 'sms', res.success, res.error);
      results.push({ channel: 'sms', recipient: reminder.client_phone, success: res.success });
    }
  }

  // 2. Recipient: Account Holder / Owner
  const shouldNotifyOwner = !hasClient || reminder.notify_account_holder_copy;

  if (shouldNotifyOwner) {
    if (reminder.channel_push) {
      const res = await pushChannel.send({
        recipient: reminder.user_id,
        subject,
        body,
        metadata: { ...baseMetadata, recipientUserId: reminder.user_id },
      });
      await logNotification(reminder.id, reminder.user_id, 'push', res.success, res.error);
      results.push({ channel: 'push', recipient: `user#${reminder.user_id}`, success: res.success });
    }

    if (reminder.channel_email && reminder.owner_email_enabled && reminder.owner_email) {
      const res = await emailChannel.send({
        recipient: reminder.owner_email,
        subject: hasClient ? `[Copy] ${subject}` : subject,
        body,
        metadata: { ...baseMetadata, recipientUserId: reminder.user_id },
      });
      await logNotification(reminder.id, reminder.user_id, 'email', res.success, res.error);
      results.push({ channel: 'email', recipient: reminder.owner_email, success: res.success });
    }

    if (reminder.channel_sms && reminder.owner_sms_enabled && reminder.owner_phone) {
      const res = await smsChannel.send({
        recipient: reminder.owner_phone,
        subject: 'SMS Alert',
        body: hasClient ? `[Copy] ${body}` : body,
        metadata: { ...baseMetadata, recipientUserId: reminder.user_id },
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
 * @param {string} [options.overrideNow] - Optional ISO date/timestamp for deterministic tests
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
    const dueReminders = await queryDueReminders(options.overrideNow || null);

    if (dueReminders.length === 0) {
      return { processed: 0, skipped: false };
    }

    console.log(`\n⏰ [DispatchEngine] Found ${dueReminders.length} due reminder(s) to process.`);

    for (const reminder of dueReminders) {
      console.log(
        `➡️  [DispatchEngine] Processing reminder #${reminder.id}: "${reminder.title}" (current status: ${reminder.status})`,
      );

      const { nextStatus, nextReminderDate, nextDeadlineDate, graceRemindersSent } =
        calculateNextStateAfterDispatch(reminder, options.overrideNow || null);

      await dispatchChannels(reminder, options.overrideNow || null);

      if (nextDeadlineDate) {
        await pool.execute(
          `UPDATE reminders
           SET last_reminded_at = NOW(),
               deadline_date = ?,
               next_reminder_date = ?,
               status = ?,
               grace_reminders_sent = ?
           WHERE id = ?`,
          [nextDeadlineDate, nextReminderDate, nextStatus, graceRemindersSent, reminder.id],
        );
      } else {
        await pool.execute(
          `UPDATE reminders
           SET last_reminded_at = NOW(),
               next_reminder_date = ?,
               status = ?,
               grace_reminders_sent = ?
           WHERE id = ?`,
          [nextReminderDate, nextStatus, graceRemindersSent, reminder.id],
        );
      }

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
  isReminderDueForOwner,
  calculateNextStateAfterDispatch,
  isDispatchRunning,
};
