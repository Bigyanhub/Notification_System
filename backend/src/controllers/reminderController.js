import { z } from 'zod';
import pool from '../config/db.js';
import { success } from '../utils/response.js';
import {
  calculateInitialState,
  advanceRecurrence,
  calculateSnoozeDate,
  computeTriggerAtUtc,
  normalizeTime,
} from '../utils/dateEngine.js';

// --------------- Validation Schemas ---------------

export const createReminderSchema = z.object({
  title: z.string().min(1, 'Title is required').max(255),
  description: z.string().max(2000).optional().nullable(),
  deadlineDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'deadlineDate must be in YYYY-MM-DD format'),
  preferredTime: z
    .string()
    .regex(/^\d{2}:\d{2}(:\d{2})?$/, 'preferredTime must be in HH:mm or HH:mm:ss format')
    .default('09:00:00'),
  recurrence: z
    .enum(['none', 'daily', 'weekly', 'monthly', 'yearly'])
    .default('none'),
  leadDays: z.coerce
    .number()
    .int()
    .min(0, 'leadDays must be greater than or equal to 0')
    .default(7),
  reRemindInterval: z
    .enum(['none', 'daily', 'every_2_days', 'every_3_days', 'weekly'])
    .default('every_3_days'),
  channelPush: z.boolean().default(true),
  channelEmail: z.boolean().default(false),
  channelSms: z.boolean().default(false),
  notifyAccountHolderCopy: z.boolean().default(true),
  autoDeleteOnComplete: z.boolean().default(false),
  clientId: z.coerce.number().int().positive('Invalid clientId').optional().nullable(),
  categoryId: z.coerce.number().int().positive('Invalid categoryId').optional().nullable(),
});

export const updateReminderSchema = z.object({
  title: z.string().min(1, 'Title cannot be empty').max(255).optional(),
  description: z.string().max(2000).optional().nullable(),
  deadlineDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'deadlineDate must be in YYYY-MM-DD format')
    .optional(),
  preferredTime: z
    .string()
    .regex(/^\d{2}:\d{2}(:\d{2})?$/, 'preferredTime must be in HH:mm or HH:mm:ss format')
    .optional(),
  recurrence: z
    .enum(['none', 'daily', 'weekly', 'monthly', 'yearly'])
    .optional(),
  leadDays: z.coerce
    .number()
    .int()
    .min(0, 'leadDays must be greater than or equal to 0')
    .optional(),
  reRemindInterval: z
    .enum(['none', 'daily', 'every_2_days', 'every_3_days', 'weekly'])
    .optional(),
  channelPush: z.boolean().optional(),
  channelEmail: z.boolean().optional(),
  channelSms: z.boolean().optional(),
  notifyAccountHolderCopy: z.boolean().optional(),
  autoDeleteOnComplete: z.boolean().optional(),
  clientId: z.coerce.number().int().positive('Invalid clientId').optional().nullable(),
  categoryId: z.coerce.number().int().positive('Invalid categoryId').optional().nullable(),
});

export const reminderQuerySchema = z.object({
  status: z
    .enum(['scheduled', 'active', 'due_today', 'overdue', 'completed', 'disabled'])
    .optional(),
  client_id: z.coerce.number().int().positive().optional(),
  category_id: z.coerce.number().int().positive().optional(),
  search: z.string().optional(),
});

export const reminderIdParamSchema = z.object({
  id: z.coerce.number().int().positive('Invalid reminder ID'),
});

export const updateStatusSchema = z.object({
  action: z.enum(['complete', 'snooze', 'disable', 'enable'], {
    errorMap: () => ({ message: "Action must be one of: 'complete', 'snooze', 'disable', 'enable'" }),
  }),
  days: z.coerce.number().int().positive('Snooze days must be positive').optional().default(1),
});

// --------------- SQL Helper Queries ---------------

const REMINDER_SELECT_FIELDS = `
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
  r.created_at,
  r.updated_at,
  c.name AS category_name,
  c.icon AS category_icon,
  cl.full_name AS client_name,
  cl.email AS client_email,
  cl.phone AS client_phone
`;

/**
 * Normalizes boolean database columns into true/false booleans.
 */
function formatReminder(row) {
  if (!row) return null;
  return {
    ...row,
    channel_push: Boolean(row.channel_push),
    channel_email: Boolean(row.channel_email),
    channel_sms: Boolean(row.channel_sms),
    notify_account_holder_copy: Boolean(row.notify_account_holder_copy),
    auto_delete_on_complete: Boolean(row.auto_delete_on_complete),
  };
}

/**
 * Retrieves the user's configured timezone.
 */
async function getUserTimezone(userId) {
  const [rows] = await pool.execute(
    `SELECT timezone FROM users WHERE id = ?`,
    [userId],
  );
  return rows[0]?.timezone || 'Asia/Kathmandu';
}

// --------------- Controllers ---------------

/**
 * GET /api/reminders
 * List reminders owned by the authenticated user with optional filtering by
 * status, client_id, category_id, or search keyword.
 */
export async function getReminders(req, res, next) {
  try {
    const { status, client_id, category_id, search } = req.query;

    const conditions = ['r.user_id = ?'];
    const params = [req.user.id];

    if (status) {
      conditions.push('r.status = ?');
      params.push(status);
    }

    if (client_id) {
      conditions.push('r.client_id = ?');
      params.push(client_id);
    }

    if (category_id) {
      conditions.push('r.category_id = ?');
      params.push(category_id);
    }

    if (search) {
      conditions.push('(r.title LIKE ? OR r.description LIKE ?)');
      params.push(`%${search}%`, `%${search}%`);
    }

    const whereClause = conditions.join(' AND ');

    const [rows] = await pool.execute(
      `SELECT ${REMINDER_SELECT_FIELDS}
       FROM reminders r
       LEFT JOIN categories c ON r.category_id = c.id
       LEFT JOIN users cl ON r.client_id = cl.id
       WHERE ${whereClause}
       ORDER BY (r.next_reminder_date IS NULL) ASC, r.next_reminder_date ASC, r.deadline_date ASC, r.created_at DESC`,
      params,
    );

    return success(res, { reminders: rows.map(formatReminder) });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/reminders
 * Creates a new reminder, computes initial status & next_reminder_date,
 * and saves to the database.
 */
export async function createReminder(req, res, next) {
  try {
    const {
      title,
      description,
      deadlineDate,
      preferredTime,
      recurrence,
      leadDays,
      reRemindInterval,
      channelPush,
      channelEmail,
      channelSms,
      notifyAccountHolderCopy,
      autoDeleteOnComplete,
      clientId,
      categoryId,
    } = req.body;

    // 1. Verify client ownership if provided
    if (clientId) {
      const [clients] = await pool.execute(
        `SELECT id FROM users WHERE id = ? AND account_id = ?`,
        [clientId, req.user.id],
      );
      if (clients.length === 0) {
        return res.status(400).json({
          success: false,
          error: {
            message: 'Invalid client ID: client does not exist or does not belong to your account.',
            code: 'INVALID_CLIENT',
          },
        });
      }
    }

    // 2. Verify category if provided
    if (categoryId) {
      const [categories] = await pool.execute(
        `SELECT id FROM categories WHERE id = ? AND ((user_id IS NULL AND is_system = TRUE) OR user_id = ?)`,
        [categoryId, req.user.id],
      );
      if (categories.length === 0) {
        return res.status(400).json({
          success: false,
          error: {
            message: 'Invalid category ID: category does not exist or is not accessible.',
            code: 'INVALID_CATEGORY',
          },
        });
      }
    }

    // 3. User timezone
    const userTimezone = await getUserTimezone(req.user.id);
    const normalizedTime = normalizeTime(preferredTime);

    // 4. Calculate initial status, next_reminder_date, and UTC trigger timestamp
    const { status, nextReminderDate } = calculateInitialState({
      deadlineDate,
      preferredTime: normalizedTime,
      leadDays,
      reRemindInterval,
      recurrence,
      timezone: userTimezone,
    });
    const nextTriggerAt = computeTriggerAtUtc(nextReminderDate, normalizedTime, userTimezone);

    // 5. Insert reminder
    const [result] = await pool.execute(
      `INSERT INTO reminders (
        user_id, client_id, category_id, title, description,
        deadline_date, preferred_time, recurrence, lead_days, re_remind_interval,
        channel_push, channel_email, channel_sms, notify_account_holder_copy,
        auto_delete_on_complete, status, next_reminder_date, next_trigger_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        req.user.id,
        clientId || null,
        categoryId || null,
        title,
        description || null,
        deadlineDate,
        normalizedTime,
        recurrence,
        leadDays,
        reRemindInterval,
        channelPush,
        channelEmail,
        channelSms,
        notifyAccountHolderCopy,
        autoDeleteOnComplete,
        status,
        nextReminderDate,
        nextTriggerAt,
      ],
    );

    // 6. Return populated reminder
    const [rows] = await pool.execute(
      `SELECT ${REMINDER_SELECT_FIELDS}
       FROM reminders r
       LEFT JOIN categories c ON r.category_id = c.id
       LEFT JOIN users cl ON r.client_id = cl.id
       WHERE r.id = ? AND r.user_id = ?`,
      [result.insertId, req.user.id],
    );

    return success(res, { reminder: formatReminder(rows[0]) }, 201);
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/reminders/:id
 * Fetches single reminder by ID scoped to authenticated owner,
 * including joined client, category, and recent notification logs.
 */
export async function getReminderById(req, res, next) {
  try {
    const reminderId = req.params.id;

    const [rows] = await pool.execute(
      `SELECT ${REMINDER_SELECT_FIELDS}
       FROM reminders r
       LEFT JOIN categories c ON r.category_id = c.id
       LEFT JOIN users cl ON r.client_id = cl.id
       WHERE r.id = ? AND r.user_id = ?`,
      [reminderId, req.user.id],
    );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: {
          message: 'Reminder not found.',
          code: 'NOT_FOUND',
        },
      });
    }

    // Fetch recent notification logs
    const [logs] = await pool.execute(
      `SELECT id, reminder_id, recipient_user_id, channel, status, error_message,
              attempt_count,
              DATE_FORMAT(next_retry_at, '%Y-%m-%d %H:%i:%s') AS next_retry_at,
              DATE_FORMAT(sent_at, '%Y-%m-%d %H:%i:%s') AS sent_at
       FROM notification_logs
       WHERE reminder_id = ?
       ORDER BY sent_at DESC
       LIMIT 10`,
      [reminderId],
    );

    const reminder = formatReminder(rows[0]);
    reminder.logs = logs;

    return success(res, { reminder });
  } catch (err) {
    next(err);
  }
}

/**
 * PUT /api/reminders/:id
 * Full or partial update of reminder fields, recalculating dates if schedules change.
 */
export async function updateReminder(req, res, next) {
  try {
    const reminderId = req.params.id;

    // Check existing reminder ownership with formatted date/time strings
    const [existingRows] = await pool.execute(
      `SELECT id, user_id, client_id, category_id, title, description,
              DATE_FORMAT(deadline_date, '%Y-%m-%d') AS deadline_date,
              TIME_FORMAT(preferred_time, '%H:%i:%s') AS preferred_time,
              recurrence, lead_days, re_remind_interval,
              channel_push, channel_email, channel_sms,
              notify_account_holder_copy, auto_delete_on_complete,
              status, DATE_FORMAT(next_reminder_date, '%Y-%m-%d') AS next_reminder_date
       FROM reminders WHERE id = ? AND user_id = ?`,
      [reminderId, req.user.id],
    );

    if (existingRows.length === 0) {
      return res.status(404).json({
        success: false,
        error: {
          message: 'Reminder not found.',
          code: 'NOT_FOUND',
        },
      });
    }

    const current = existingRows[0];
    const userTimezone = await getUserTimezone(req.user.id);

    const {
      title,
      description,
      deadlineDate,
      preferredTime,
      recurrence,
      leadDays,
      reRemindInterval,
      channelPush,
      channelEmail,
      channelSms,
      notifyAccountHolderCopy,
      autoDeleteOnComplete,
      clientId,
      categoryId,
    } = req.body;

    // Verify client ownership if changed
    if (clientId !== undefined && clientId !== null) {
      const [clients] = await pool.execute(
        `SELECT id FROM users WHERE id = ? AND account_id = ?`,
        [clientId, req.user.id],
      );
      if (clients.length === 0) {
        return res.status(400).json({
          success: false,
          error: {
            message: 'Invalid client ID: client does not exist or does not belong to your account.',
            code: 'INVALID_CLIENT',
          },
        });
      }
    }

    // Verify category if changed
    if (categoryId !== undefined && categoryId !== null) {
      const [categories] = await pool.execute(
        `SELECT id FROM categories WHERE id = ? AND ((user_id IS NULL AND is_system = TRUE) OR user_id = ?)`,
        [categoryId, req.user.id],
      );
      if (categories.length === 0) {
        return res.status(400).json({
          success: false,
          error: {
            message: 'Invalid category ID: category does not exist or is not accessible.',
            code: 'INVALID_CATEGORY',
          },
        });
      }
    }

    const newTitle = title !== undefined ? title : current.title;
    const newDescription = description !== undefined ? description : current.description;
    const newDeadlineDate = deadlineDate !== undefined ? deadlineDate : current.deadline_date;
    const newPreferredTime =
      preferredTime !== undefined
        ? normalizeTime(preferredTime)
        : current.preferred_time;
    const newRecurrence = recurrence !== undefined ? recurrence : current.recurrence;
    const newLeadDays = leadDays !== undefined ? leadDays : current.lead_days;
    const newReRemindInterval =
      reRemindInterval !== undefined ? reRemindInterval : current.re_remind_interval;
    const newChannelPush = channelPush !== undefined ? channelPush : current.channel_push;
    const newChannelEmail = channelEmail !== undefined ? channelEmail : current.channel_email;
    const newChannelSms = channelSms !== undefined ? channelSms : current.channel_sms;
    const newNotifyCopy =
      notifyAccountHolderCopy !== undefined
        ? notifyAccountHolderCopy
        : current.notify_account_holder_copy;
    const newAutoDelete =
      autoDeleteOnComplete !== undefined
        ? autoDeleteOnComplete
        : current.auto_delete_on_complete;
    const newClientId = clientId !== undefined ? clientId : current.client_id;
    const newCategoryId = categoryId !== undefined ? categoryId : current.category_id;

    // Recalculate status and next_reminder_date only if not paused/completed
    const scheduleChanged =
      deadlineDate !== undefined ||
      leadDays !== undefined ||
      reRemindInterval !== undefined ||
      recurrence !== undefined;

    let newStatus = current.status;
    let newNextReminderDate = current.next_reminder_date;

    const isActiveLifecycle =
      current.status !== 'disabled' && current.status !== 'completed';

    if (isActiveLifecycle && (scheduleChanged || current.status === 'scheduled' || current.status === 'active')) {
      const calculated = calculateInitialState({
        deadlineDate: newDeadlineDate,
        preferredTime: newPreferredTime,
        leadDays: newLeadDays,
        reRemindInterval: newReRemindInterval,
        recurrence: newRecurrence,
        timezone: userTimezone,
      });
      newStatus = calculated.status;
      newNextReminderDate = calculated.nextReminderDate;
    }

    const newNextTriggerAt = isActiveLifecycle
      ? computeTriggerAtUtc(newNextReminderDate, newPreferredTime, userTimezone)
      : null;

    await pool.execute(
      `UPDATE reminders SET
        title = ?,
        description = ?,
        deadline_date = ?,
        preferred_time = ?,
        recurrence = ?,
        lead_days = ?,
        re_remind_interval = ?,
        channel_push = ?,
        channel_email = ?,
        channel_sms = ?,
        notify_account_holder_copy = ?,
        auto_delete_on_complete = ?,
        client_id = ?,
        category_id = ?,
        status = ?,
        next_reminder_date = ?,
        next_trigger_at = ?
       WHERE id = ? AND user_id = ?`,
      [
        newTitle,
        newDescription,
        newDeadlineDate,
        newPreferredTime,
        newRecurrence,
        newLeadDays,
        newReRemindInterval,
        newChannelPush,
        newChannelEmail,
        newChannelSms,
        newNotifyCopy,
        newAutoDelete,
        newClientId,
        newCategoryId,
        newStatus,
        newNextReminderDate,
        newNextTriggerAt,
        reminderId,
        req.user.id,
      ],
    );

    const [rows] = await pool.execute(
      `SELECT ${REMINDER_SELECT_FIELDS}
       FROM reminders r
       LEFT JOIN categories c ON r.category_id = c.id
       LEFT JOIN users cl ON r.client_id = cl.id
       WHERE r.id = ? AND r.user_id = ?`,
      [reminderId, req.user.id],
    );

    return success(res, { reminder: formatReminder(rows[0]) });
  } catch (err) {
    next(err);
  }
}

/**
 * DELETE /api/reminders/:id
 * Deletes a reminder scoped to authenticated user.
 */
export async function deleteReminder(req, res, next) {
  try {
    const reminderId = req.params.id;

    const [result] = await pool.execute(
      `DELETE FROM reminders WHERE id = ? AND user_id = ?`,
      [reminderId, req.user.id],
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        error: {
          message: 'Reminder not found.',
          code: 'NOT_FOUND',
        },
      });
    }

    return success(res, { message: 'Reminder deleted successfully.' });
  } catch (err) {
    next(err);
  }
}

/**
 * PATCH /api/reminders/:id/status
 * Handles state transitions: complete, snooze, disable, enable.
 */
export async function updateReminderStatus(req, res, next) {
  try {
    const reminderId = req.params.id;
    const { action, days } = req.body;

    const [rows] = await pool.execute(
      `SELECT id, user_id, client_id, category_id, title, description,
              DATE_FORMAT(deadline_date, '%Y-%m-%d') AS deadline_date,
              TIME_FORMAT(preferred_time, '%H:%i:%s') AS preferred_time,
              recurrence, lead_days, re_remind_interval,
              channel_push, channel_email, channel_sms,
              notify_account_holder_copy, auto_delete_on_complete,
              status, DATE_FORMAT(next_reminder_date, '%Y-%m-%d') AS next_reminder_date
       FROM reminders WHERE id = ? AND user_id = ?`,
      [reminderId, req.user.id],
    );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: {
          message: 'Reminder not found.',
          code: 'NOT_FOUND',
        },
      });
    }

    const reminder = rows[0];
    const userTimezone = await getUserTimezone(req.user.id);

    // 1. Action: complete
    if (action === 'complete') {
      if (reminder.recurrence && reminder.recurrence !== 'none') {
        // Advance recurrence cycle
        const nextCycle = advanceRecurrence({
          deadlineDate: reminder.deadline_date,
          recurrence: reminder.recurrence,
          leadDays: reminder.lead_days,
          reRemindInterval: reminder.re_remind_interval,
          preferredTime: reminder.preferred_time,
          timezone: userTimezone,
        });
        const nextTriggerAt = computeTriggerAtUtc(
          nextCycle.nextReminderDate,
          reminder.preferred_time,
          userTimezone,
        );

        await pool.execute(
          `UPDATE reminders SET
            deadline_date = ?,
            status = ?,
            next_reminder_date = ?,
            next_trigger_at = ?,
            grace_reminders_sent = 0
           WHERE id = ? AND user_id = ?`,
          [
            nextCycle.deadlineDate,
            nextCycle.status,
            nextCycle.nextReminderDate,
            nextTriggerAt,
            reminderId,
            req.user.id,
          ],
        );
      } else {
        // One-time reminder
        if (reminder.auto_delete_on_complete) {
          await pool.execute(
            `DELETE FROM reminders WHERE id = ? AND user_id = ?`,
            [reminderId, req.user.id],
          );
          return success(res, {
            deleted: true,
            message: 'Reminder completed and auto-deleted.',
          });
        }

        await pool.execute(
          `UPDATE reminders SET
            status = 'completed',
            next_reminder_date = NULL,
            next_trigger_at = NULL
           WHERE id = ? AND user_id = ?`,
          [reminderId, req.user.id],
        );
      }
    }

    // 2. Action: snooze
    if (action === 'snooze') {
      const snoozeDate = calculateSnoozeDate({
        days: days || 1,
        timezone: userTimezone,
      });
      const nextTriggerAt = computeTriggerAtUtc(
        snoozeDate,
        reminder.preferred_time,
        userTimezone,
      );

      await pool.execute(
        `UPDATE reminders SET
          next_reminder_date = ?,
          next_trigger_at = ?,
          status = 'active'
         WHERE id = ? AND user_id = ?`,
        [snoozeDate, nextTriggerAt, reminderId, req.user.id],
      );
    }

    // 3. Action: disable
    if (action === 'disable') {
      await pool.execute(
        `UPDATE reminders SET
          status = 'disabled',
          next_reminder_date = NULL,
          next_trigger_at = NULL
         WHERE id = ? AND user_id = ?`,
        [reminderId, req.user.id],
      );
    }

    // 4. Action: enable
    if (action === 'enable') {
      const calculated = calculateInitialState({
        deadlineDate: reminder.deadline_date,
        preferredTime: reminder.preferred_time,
        leadDays: reminder.lead_days,
        reRemindInterval: reminder.re_remind_interval,
        recurrence: reminder.recurrence,
        timezone: userTimezone,
      });
      const nextTriggerAt = computeTriggerAtUtc(
        calculated.nextReminderDate,
        reminder.preferred_time,
        userTimezone,
      );

      await pool.execute(
        `UPDATE reminders SET
          status = ?,
          next_reminder_date = ?,
          next_trigger_at = ?
         WHERE id = ? AND user_id = ?`,
        [calculated.status, calculated.nextReminderDate, nextTriggerAt, reminderId, req.user.id],
      );
    }

    // Fetch updated reminder
    const [updatedRows] = await pool.execute(
      `SELECT ${REMINDER_SELECT_FIELDS}
       FROM reminders r
       LEFT JOIN categories c ON r.category_id = c.id
       LEFT JOIN users cl ON r.client_id = cl.id
       WHERE r.id = ? AND r.user_id = ?`,
      [reminderId, req.user.id],
    );

    return success(res, { reminder: formatReminder(updatedRows[0]) });
  } catch (err) {
    next(err);
  }
}
