import { DateTime } from 'luxon';

/**
 * Re-remind interval mapping to number of days.
 */
export const INTERVAL_DAYS = {
  daily: 1,
  every_2_days: 2,
  every_3_days: 3,
  weekly: 7,
  none: 0,
};

/**
 * Normalizes an input date (string 'YYYY-MM-DD', Date object, or ISO string)
 * into a Luxon DateTime set to the start of day in the specified timezone.
 *
 * @param {string|Date|DateTime} dateInput
 * @param {string} timezone
 * @returns {DateTime}
 */
export function parseDate(dateInput, timezone = 'Asia/Kathmandu') {
  if (!dateInput) {
    throw new Error('Date input is required');
  }

  if (DateTime.isDateTime(dateInput)) {
    return dateInput.setZone(timezone).startOf('day');
  }

  if (dateInput instanceof Date) {
    return DateTime.fromJSDate(dateInput, { zone: timezone }).startOf('day');
  }

  const str = String(dateInput).trim();
  // Extract YYYY-MM-DD prefix if full ISO string
  const datePart = str.length >= 10 ? str.slice(0, 10) : str;
  const parsed = DateTime.fromISO(datePart, { zone: timezone });

  if (!parsed.isValid) {
    throw new Error(`Invalid date format: ${dateInput} (${parsed.invalidExplanation})`);
  }

  return parsed.startOf('day');
}

/**
 * Normalizes a time string (e.g. '09:00' or '09:00:00') to 'HH:mm:ss'.
 *
 * @param {string} timeStr
 * @returns {string}
 */
export function normalizeTime(timeStr = '09:00:00') {
  if (!timeStr) return '09:00:00';
  const parts = String(timeStr).trim().split(':');
  const h = (parts[0] || '09').padStart(2, '0');
  const m = (parts[1] || '00').padStart(2, '0');
  const s = (parts[2] || '00').padStart(2, '0');
  return `${h}:${m}:${s}`;
}

/**
 * Calculates the initial status and next_reminder_date for a newly created or updated reminder.
 *
 * Calculation Rules:
 * - First Reminder Date = deadline_date - lead_days
 * - If today < First Reminder Date:
 *     status = 'scheduled'
 *     next_reminder_date = First Reminder Date
 * - If today >= First Reminder Date AND today < deadline_date:
 *     status = 'active'
 *     next_reminder_date = next recurring date on or after today based on re_remind_interval (or deadline if none)
 * - If today == deadline_date:
 *     status = 'due_today'
 *     next_reminder_date = deadline_date
 * - If today > deadline_date:
 *     status = 'overdue'
 *     next_reminder_date = null
 *
 * Special case: recurrence === 'daily' triggers daily until deadline:
 * - If today < deadline_date: status = 'active', next_reminder_date = today
 * - If today == deadline_date: status = 'due_today', next_reminder_date = deadline_date
 * - If today > deadline_date: status = 'overdue', next_reminder_date = null
 *
 * @param {Object} params
 * @param {string|Date} params.deadlineDate
 * @param {string} [params.preferredTime='09:00:00']
 * @param {number} [params.leadDays=7]
 * @param {string} [params.reRemindInterval='every_3_days']
 * @param {string} [params.recurrence='none']
 * @param {string} [params.timezone='Asia/Kathmandu']
 * @param {string|Date|null} [params.now=null]
 * @returns {{ status: string, nextReminderDate: string|null }}
 */
export function calculateInitialState({
  deadlineDate,
  preferredTime = '09:00:00',
  leadDays = 7,
  reRemindInterval = 'every_3_days',
  recurrence = 'none',
  timezone = 'Asia/Kathmandu',
  now = null,
}) {
  const currentDateTime = now
    ? parseDate(now, timezone)
    : DateTime.now().setZone(timezone).startOf('day');

  const deadline = parseDate(deadlineDate, timezone);
  const diffDays = Math.round(deadline.diff(currentDateTime, 'days').days);

  // 1. Past deadline
  if (diffDays < 0) {
    return {
      status: 'overdue',
      nextReminderDate: null,
    };
  }

  // 2. Deadline is today
  if (diffDays === 0) {
    return {
      status: 'due_today',
      nextReminderDate: deadline.toISODate(),
    };
  }

  // 3. Daily recurrence: bypasses lead_days, active immediately until deadline
  if (recurrence === 'daily') {
    return {
      status: 'active',
      nextReminderDate: currentDateTime.toISODate(),
    };
  }

  // 4. Standard reminder calculation with lead_days
  const lead = Math.max(0, parseInt(leadDays, 10) || 0);
  const firstReminder = deadline.minus({ days: lead });

  // If today is before first reminder date
  if (currentDateTime < firstReminder) {
    return {
      status: 'scheduled',
      nextReminderDate: firstReminder.toISODate(),
    };
  }

  // If today is on or after first reminder date, but before deadline -> active
  const intervalDays = INTERVAL_DAYS[reRemindInterval] ?? 3;

  if (intervalDays <= 0) {
    // No re-remind interval: only fires on firstReminder or deadline
    return {
      status: 'active',
      nextReminderDate: currentDateTime.equals(firstReminder)
        ? firstReminder.toISODate()
        : deadline.toISODate(),
    };
  }

  // Walk forward from firstReminder by interval until reaching or passing today
  let cursor = firstReminder;
  while (cursor < currentDateTime) {
    cursor = cursor.plus({ days: intervalDays });
  }

  // Cap at deadline
  const nextDate = cursor > deadline ? deadline : cursor;

  return {
    status: 'active',
    nextReminderDate: nextDate.toISODate(),
  };
}

/**
 * Calculates the next reminder date after a dispatch has completed.
 *
 * @param {Object} params
 * @param {string|Date} params.deadlineDate
 * @param {string|Date} params.lastRemindedDate
 * @param {string} [params.reRemindInterval='every_3_days']
 * @param {string} [params.timezone='Asia/Kathmandu']
 * @returns {string}
 */
export function calculateNextReminderAfterDispatch({
  deadlineDate,
  lastRemindedDate,
  reRemindInterval = 'every_3_days',
  timezone = 'Asia/Kathmandu',
}) {
  const deadline = parseDate(deadlineDate, timezone);
  const last = parseDate(lastRemindedDate, timezone);
  const intervalDays = INTERVAL_DAYS[reRemindInterval] ?? 3;

  if (intervalDays <= 0) {
    return deadline.toISODate();
  }

  const next = last.plus({ days: intervalDays });
  return (next > deadline ? deadline : next).toISODate();
}

/**
 * Advances a recurring reminder to its next cycle upon completion.
 *
 * @param {Object} params
 * @param {string|Date} params.deadlineDate
 * @param {string} params.recurrence - 'daily', 'weekly', 'monthly', 'yearly'
 * @param {number} [params.leadDays=7]
 * @param {string} [params.reRemindInterval='every_3_days']
 * @param {string} [params.preferredTime='09:00:00']
 * @param {string} [params.timezone='Asia/Kathmandu']
 * @param {string|Date|null} [params.now=null]
 * @returns {{ deadlineDate: string, status: string, nextReminderDate: string|null } | null}
 */
export function advanceRecurrence({
  deadlineDate,
  recurrence,
  leadDays = 7,
  reRemindInterval = 'every_3_days',
  preferredTime = '09:00:00',
  timezone = 'Asia/Kathmandu',
  now = null,
}) {
  if (!recurrence || recurrence === 'none') {
    return null;
  }

  const currentDeadline = parseDate(deadlineDate, timezone);
  let nextDeadline;

  switch (recurrence) {
    case 'yearly':
      nextDeadline = currentDeadline.plus({ years: 1 });
      break;
    case 'monthly':
      nextDeadline = currentDeadline.plus({ months: 1 });
      break;
    case 'weekly':
      nextDeadline = currentDeadline.plus({ weeks: 1 });
      break;
    case 'daily':
      nextDeadline = currentDeadline.plus({ days: 1 });
      break;
    default:
      return null;
  }

  const nextDeadlineStr = nextDeadline.toISODate();
  const state = calculateInitialState({
    deadlineDate: nextDeadlineStr,
    preferredTime,
    leadDays,
    reRemindInterval,
    recurrence,
    timezone,
    now,
  });

  return {
    deadlineDate: nextDeadlineStr,
    status: state.status,
    nextReminderDate: state.nextReminderDate,
  };
}

/**
 * Converts a user-local reminder date ('YYYY-MM-DD') and preferred time ('HH:mm:ss')
 * in the user's IANA timezone into a UTC MySQL DATETIME string ('YYYY-MM-DD HH:mm:ss').
 *
 * @param {string|null} nextReminderDate
 * @param {string} [preferredTime='09:00:00']
 * @param {string} [timezone='Asia/Kathmandu']
 * @returns {string|null}
 */
export function computeTriggerAtUtc(
  nextReminderDate,
  preferredTime = '09:00:00',
  timezone = 'Asia/Kathmandu',
) {
  if (!nextReminderDate) return null;
  const datePart = String(nextReminderDate).trim().slice(0, 10);
  const timePart = normalizeTime(preferredTime);
  const localDt = DateTime.fromISO(`${datePart}T${timePart}`, { zone: timezone || 'Asia/Kathmandu' });
  if (!localDt.isValid) {
    throw new Error(`Invalid trigger datetime: ${datePart}T${timePart} in ${timezone}`);
  }
  return localDt.toUTC().toFormat('yyyy-MM-dd HH:mm:ss');
}

/**
 * Computes a new next_reminder_date when a reminder is snoozed.
 *
 * @param {Object} params
 * @param {number} [params.days=1] - Number of days to snooze
 * @param {string} [params.timezone='Asia/Kathmandu']
 * @param {string|Date|null} [params.now=null]
 * @returns {string} - 'YYYY-MM-DD'
 */
export function calculateSnoozeDate({
  days = 1,
  timezone = 'Asia/Kathmandu',
  now = null,
}) {
  const currentDateTime = now
    ? parseDate(now, timezone)
    : DateTime.now().setZone(timezone).startOf('day');

  const snoozeDays = Math.max(1, parseInt(days, 10) || 1);
  return currentDateTime.plus({ days: snoozeDays }).toISODate();
}
