import { DateTime } from 'luxon';
import pool from '../config/db.js';
import { pushChannel, emailChannel, smsChannel } from '../channels/index.js';
import {
  advanceRecurrence,
  computeTriggerAtUtc,
  INTERVAL_DAYS,
} from '../utils/dateEngine.js';
import { calculateNextRetry, logAttempt } from './loggerService.js';

let isRunning = false;
const DISPATCH_BATCH_SIZE = 50;
const DISPATCH_CONCURRENCY = 10;

/**
 * Returns whether the dispatch engine is currently processing a run.
 */
export function isDispatchRunning() {
  return isRunning;
}

/**
 * Resolves the UTC cutoff timestamp ('YYYY-MM-DD HH:mm:ss') used in indexed SQL scans.
 */
function resolveUtcCutoff(overrideNow = null) {
  if (!overrideNow) {
    return DateTime.utc().toFormat('yyyy-MM-dd HH:mm:ss');
  }
  const str = String(overrideNow).trim();
  const parsed = DateTime.fromISO(str, { zone: 'utc' });
  if (!parsed.isValid) {
    return DateTime.utc().toFormat('yyyy-MM-dd HH:mm:ss');
  }
  const effective = str.length === 10 ? parsed.endOf('day') : parsed;
  return effective.toUTC().toFormat('yyyy-MM-dd HH:mm:ss');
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
 * Pure helper evaluating whether a reminder row is due right now in its owner's timezone.
 * If next_trigger_at is present, compares UTC timestamps directly; otherwise compares local date/time.
 */
export function isReminderDueForOwner(reminder, overrideNow = null) {
  if (reminder.next_trigger_at) {
    const cutoff = resolveUtcCutoff(overrideNow);
    return reminder.next_trigger_at <= cutoff;
  }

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
    const isDateOnlyOverride =
      overrideNow !== null && String(overrideNow).trim().length === 10;
    return isDateOnlyOverride || localTime >= preferredTime;
  }

  return false;
}

const DUE_SELECT_SQL = `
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
    DATE_FORMAT(r.next_trigger_at, '%Y-%m-%d %H:%i:%s') AS next_trigger_at,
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
    AND r.next_trigger_at IS NOT NULL
    AND r.next_trigger_at <= ?
  ORDER BY r.next_trigger_at ASC
`;

/**
 * Pure B-tree indexed UTC range query for due reminders.
 * MySQL returns 0 rows on idle ticks without scanning full-day candidates in Node.js.
 *
 * @param {string|null} [overrideNow=null] - Optional ISO timestamp/date for deterministic tests
 */
export async function queryDueReminders(overrideNow = null) {
  const utcCutoff = resolveUtcCutoff(overrideNow);
  const [rows] = await pool.execute(`${DUE_SELECT_SQL} LIMIT 100`, [utcCutoff]);
  return rows;
}

/**
 * Calculates the next state (status, next_reminder_date, grace_reminders_sent, and optional nextDeadlineDate)
 * for a reminder after dispatch.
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

  // 2. Daily recurring reminder rolls straight to next day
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

  // 3. On deadline day (diffDays === 0) -> enter overdue grace window tomorrow
  if (diffDays === 0) {
    return {
      nextStatus: 'overdue',
      nextReminderDate: today.plus({ days: 1 }).toISODate(),
      graceRemindersSent: 0,
    };
  }

  // 4. Already overdue (diffDays < 0)
  const sentCount = (reminder.grace_reminders_sent || 0) + 1;
  const overdueDays = Math.abs(diffDays);

  if (recurrence !== 'none') {
    if (overdueDays < 3 && sentCount < 3) {
      return {
        nextStatus: 'overdue',
        nextReminderDate: today.plus({ days: 1 }).toISODate(),
        graceRemindersSent: sentCount,
      };
    }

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

  // One-time reminder ('none'): 2 grace alerts, then stops
  const hasMoreOneTimeGrace = sentCount < 2;
  return {
    nextStatus: 'overdue',
    nextReminderDate: hasMoreOneTimeGrace ? today.plus({ days: 1 }).toISODate() : null,
    graceRemindersSent: sentCount,
  };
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
 * Dispatches all active & permitted channels for a single reminder concurrently.
 */
async function dispatchChannels(reminder, overrideNow = null) {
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

  const tasks = [];
  const hasClient = Boolean(reminder.client_id);

  // 1. Client channels
  if (hasClient) {
    if (reminder.channel_email && reminder.owner_email_enabled && reminder.client_email) {
      tasks.push(
        emailChannel
          .send({
            recipient: reminder.client_email,
            subject,
            body,
            metadata: { ...baseMetadata, recipientUserId: reminder.client_id },
          })
          .then(async (res) => {
            await logNotification(reminder.id, reminder.client_id, 'email', res.success, res.error);
            return { channel: 'email', recipient: reminder.client_email, success: res.success };
          }),
      );
    }

    if (reminder.channel_sms && reminder.owner_sms_enabled && reminder.client_phone) {
      tasks.push(
        smsChannel
          .send({
            recipient: reminder.client_phone,
            subject: 'SMS Alert',
            body,
            metadata: { ...baseMetadata, recipientUserId: reminder.client_id },
          })
          .then(async (res) => {
            await logNotification(reminder.id, reminder.client_id, 'sms', res.success, res.error);
            return { channel: 'sms', recipient: reminder.client_phone, success: res.success };
          }),
      );
    }
  }

  // 2. Owner channels
  const shouldNotifyOwner = !hasClient || reminder.notify_account_holder_copy;
  if (shouldNotifyOwner) {
    if (reminder.channel_push) {
      tasks.push(
        pushChannel
          .send({
            recipient: reminder.user_id,
            subject,
            body,
            metadata: { ...baseMetadata, recipientUserId: reminder.user_id },
          })
          .then(async (res) => {
            await logNotification(reminder.id, reminder.user_id, 'push', res.success, res.error);
            return { channel: 'push', recipient: `user#${reminder.user_id}`, success: res.success };
          }),
      );
    }

    if (reminder.channel_email && reminder.owner_email_enabled && reminder.owner_email) {
      tasks.push(
        emailChannel
          .send({
            recipient: reminder.owner_email,
            subject: hasClient ? `[Copy] ${subject}` : subject,
            body,
            metadata: { ...baseMetadata, recipientUserId: reminder.user_id },
          })
          .then(async (res) => {
            await logNotification(reminder.id, reminder.user_id, 'email', res.success, res.error);
            return { channel: 'email', recipient: reminder.owner_email, success: res.success };
          }),
      );
    }

    if (reminder.channel_sms && reminder.owner_sms_enabled && reminder.owner_phone) {
      tasks.push(
        smsChannel
          .send({
            recipient: reminder.owner_phone,
            subject: 'SMS Alert',
            body: hasClient ? `[Copy] ${body}` : body,
            metadata: { ...baseMetadata, recipientUserId: reminder.user_id },
          })
          .then(async (res) => {
            await logNotification(reminder.id, reminder.user_id, 'sms', res.success, res.error);
            return { channel: 'sms', recipient: reminder.owner_phone, success: res.success };
          }),
      );
    }
  }

  const settled = await Promise.allSettled(tasks);
  return settled.filter((r) => r.status === 'fulfilled').map((r) => r.value);
}

/**
 * Runs an async handler across items in bounded concurrency chunks.
 */
async function runInBatches(items, batchSize, handler) {
  for (let i = 0; i < items.length; i += batchSize) {
    const chunk = items.slice(i, i + batchSize);
    await Promise.allSettled(chunk.map((item) => handler(item)));
  }
}

/**
 * Main coordinator function.
 * Step 1: Claims due reminders inside a fast DB transaction using FOR UPDATE OF r SKIP LOCKED,
 *         advancing their state & UTC next_trigger_at immediately (multi-worker safe).
 * Step 2: Releases DB locks and dispatches notifications across channels in parallel batches.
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
  const overrideNow = options.overrideNow || null;
  const utcCutoff = resolveUtcCutoff(overrideNow);

  try {
    // 1. Atomic claim transaction
    const conn = await pool.getConnection();
    let claimedReminders = [];

    try {
      await conn.beginTransaction();

      const [rows] = await conn.execute(
        `${DUE_SELECT_SQL} LIMIT ? FOR UPDATE OF r SKIP LOCKED`,
        [utcCutoff, String(DISPATCH_BATCH_SIZE)],
      );

      if (rows.length === 0) {
        await conn.commit();
        return { processed: 0, skipped: false };
      }

      for (const reminder of rows) {
        const { nextStatus, nextReminderDate, nextDeadlineDate, graceRemindersSent } =
          calculateNextStateAfterDispatch(reminder, overrideNow);

        const nextTriggerAt = computeTriggerAtUtc(
          nextReminderDate,
          reminder.preferred_time,
          reminder.owner_timezone || 'Asia/Kathmandu',
        );

        if (nextDeadlineDate) {
          await conn.execute(
            `UPDATE reminders
             SET last_reminded_at = NOW(),
                 deadline_date = ?,
                 next_reminder_date = ?,
                 next_trigger_at = ?,
                 status = ?,
                 grace_reminders_sent = ?
             WHERE id = ?`,
            [nextDeadlineDate, nextReminderDate, nextTriggerAt, nextStatus, graceRemindersSent, reminder.id],
          );
        } else {
          await conn.execute(
            `UPDATE reminders
             SET last_reminded_at = NOW(),
                 next_reminder_date = ?,
                 next_trigger_at = ?,
                 status = ?,
                 grace_reminders_sent = ?
             WHERE id = ?`,
            [nextReminderDate, nextTriggerAt, nextStatus, graceRemindersSent, reminder.id],
          );
        }
      }

      await conn.commit();
      claimedReminders = rows;
    } catch (txErr) {
      await conn.rollback();
      throw txErr;
    } finally {
      conn.release();
    }

    console.log(`\n⏰ [DispatchEngine] Claimed ${claimedReminders.length} due reminder(s) for dispatch.`);

    // 2. Concurrent channel delivery outside the DB lock
    await runInBatches(claimedReminders, DISPATCH_CONCURRENCY, async (reminder) => {
      console.log(`➡️  [DispatchEngine] Dispatching reminder #${reminder.id}: "${reminder.title}"`);
      await dispatchChannels(reminder, overrideNow);
    });

    return { processed: claimedReminders.length, skipped: false };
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
