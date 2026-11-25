import { z } from 'zod';
import pool from '../config/db.js';
import env from '../config/env.js';
import { pushChannel, emailChannel, smsChannel } from '../channels/index.js';
import { success } from '../utils/response.js';

// --------------- Validation Schemas ---------------

export const adminAccountsQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  search: z.string().optional(),
  role: z.enum(['superadmin', 'user']).optional(),
  status: z.enum(['active', 'contact', 'invited', 'suspended']).optional(),
});

export const adminAccountIdParamSchema = z.object({
  id: z.coerce.number().int().positive('Invalid user/account ID'),
});

export const adminUpdateChannelsSchema = z
  .object({
    isEmailChannelEnabled: z.boolean().optional(),
    isSmsChannelEnabled: z.boolean().optional(),
    status: z.enum(['active', 'contact', 'invited', 'suspended']).optional(),
  })
  .refine(
    (data) =>
      data.isEmailChannelEnabled !== undefined ||
      data.isSmsChannelEnabled !== undefined ||
      data.status !== undefined,
    { message: 'At least one field (isEmailChannelEnabled, isSmsChannelEnabled, status) must be provided.' },
  );

export const adminLogsQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  channel: z.enum(['push', 'email', 'sms']).optional(),
  status: z.enum(['pending', 'sent', 'failed']).optional(),
  search: z.string().optional(),
});

export const adminTestChannelSchema = z.object({
  channel: z.enum(['push', 'email', 'sms']),
  recipient: z.string().optional(),
  message: z.string().max(500).optional(),
});

// --------------- Helpers ---------------

function formatAccount(row) {
  if (!row) return null;
  return {
    ...row,
    is_email_channel_enabled: Boolean(row.is_email_channel_enabled),
    is_sms_channel_enabled: Boolean(row.is_sms_channel_enabled),
    reminder_count: Number(row.reminder_count || 0),
    client_count: Number(row.client_count || 0),
  };
}

// --------------- Controllers ---------------

/**
 * GET /api/admin/accounts
 * Lists all user accounts with pagination, search, and reminder/client counts.
 */
export async function getAccounts(req, res, next) {
  try {
    const { page, limit, search, role, status } = req.query;
    const offset = (Math.max(1, page) - 1) * limit;

    const conditions = [];
    const params = [];

    if (search) {
      conditions.push('(u.full_name LIKE ? OR u.email LIKE ? OR u.phone LIKE ?)');
      params.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }

    if (role) {
      conditions.push('u.role = ?');
      params.push(role);
    }

    if (status) {
      conditions.push('u.status = ?');
      params.push(status);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    // Total count for pagination
    const [countRows] = await pool.execute(
      `SELECT COUNT(*) AS total FROM users u ${whereClause}`,
      params,
    );
    const total = countRows[0].total;

    // Paginated accounts list
    const [rows] = await pool.execute(
      `SELECT
        u.id,
        u.account_id,
        u.full_name,
        u.email,
        u.phone,
        u.role,
        u.status,
        u.is_email_channel_enabled,
        u.is_sms_channel_enabled,
        u.timezone,
        u.created_at,
        u.updated_at,
        (SELECT COUNT(*) FROM reminders r WHERE r.user_id = u.id) AS reminder_count,
        (SELECT COUNT(*) FROM users c WHERE c.account_id = u.id) AS client_count
       FROM users u
       ${whereClause}
       ORDER BY u.created_at DESC
       LIMIT ? OFFSET ?`,
      [...params, String(limit), String(offset)],
    );

    return success(res, {
      accounts: rows.map(formatAccount),
      total,
      page,
      limit,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * PATCH /api/admin/accounts/:id/channels
 * Allows superadmins to toggle expensive channels (Email, SMS) and account status.
 */
export async function updateAccountChannels(req, res, next) {
  try {
    const targetUserId = req.params.id;
    const { isEmailChannelEnabled, isSmsChannelEnabled, status } = req.body;

    const [existing] = await pool.execute(
      `SELECT id, role, is_email_channel_enabled, is_sms_channel_enabled, status FROM users WHERE id = ?`,
      [targetUserId],
    );

    if (existing.length === 0) {
      return res.status(404).json({
        success: false,
        error: {
          message: 'Account not found.',
          code: 'NOT_FOUND',
        },
      });
    }

    const current = existing[0];
    const newEmailEnabled =
      isEmailChannelEnabled !== undefined ? isEmailChannelEnabled : current.is_email_channel_enabled;
    const newSmsEnabled =
      isSmsChannelEnabled !== undefined ? isSmsChannelEnabled : current.is_sms_channel_enabled;
    const newStatus = status !== undefined ? status : current.status;

    await pool.execute(
      `UPDATE users
       SET is_email_channel_enabled = ?,
           is_sms_channel_enabled = ?,
           status = ?
       WHERE id = ?`,
      [newEmailEnabled, newSmsEnabled, newStatus, targetUserId],
    );

    const [updatedRows] = await pool.execute(
      `SELECT
        u.id,
        u.account_id,
        u.full_name,
        u.email,
        u.phone,
        u.role,
        u.status,
        u.is_email_channel_enabled,
        u.is_sms_channel_enabled,
        u.timezone,
        u.created_at,
        u.updated_at,
        (SELECT COUNT(*) FROM reminders r WHERE r.user_id = u.id) AS reminder_count,
        (SELECT COUNT(*) FROM users c WHERE c.account_id = u.id) AS client_count
       FROM users u
       WHERE u.id = ?`,
      [targetUserId],
    );

    return success(res, { account: formatAccount(updatedRows[0]) });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/admin/logs
 * Queries system-wide delivery audit logs across all users.
 */
export async function getSystemLogs(req, res, next) {
  try {
    const { page, limit, channel, status, search } = req.query;
    const offset = (Math.max(1, page) - 1) * limit;

    const conditions = [];
    const params = [];

    if (channel) {
      conditions.push('nl.channel = ?');
      params.push(channel);
    }

    if (status) {
      conditions.push('nl.status = ?');
      params.push(status);
    }

    if (search) {
      conditions.push('(r.title LIKE ? OR u.email LIKE ? OR u.full_name LIKE ?)');
      params.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const [countRows] = await pool.execute(
      `SELECT COUNT(*) AS total
       FROM notification_logs nl
       JOIN reminders r ON nl.reminder_id = r.id
       JOIN users u ON nl.recipient_user_id = u.id
       ${whereClause}`,
      params,
    );
    const total = countRows[0].total;

    const [rows] = await pool.execute(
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
        r.user_id AS owner_id,
        owner.full_name AS owner_name,
        owner.email AS owner_email,
        u.full_name AS recipient_name,
        u.email AS recipient_email,
        u.phone AS recipient_phone
       FROM notification_logs nl
       JOIN reminders r ON nl.reminder_id = r.id
       JOIN users owner ON r.user_id = owner.id
       JOIN users u ON nl.recipient_user_id = u.id
       ${whereClause}
       ORDER BY nl.sent_at DESC
       LIMIT ? OFFSET ?`,
      [...params, String(limit), String(offset)],
    );

    return success(res, {
      logs: rows,
      total,
      page,
      limit,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/admin/metrics
 * Aggregates high-level platform health and delivery metrics.
 */
export async function getPlatformMetrics(req, res, next) {
  try {
    // 1. User counts
    const [userStats] = await pool.execute(`
      SELECT
        COUNT(*) AS total_accounts,
        SUM(CASE WHEN account_id IS NULL AND status != 'contact' AND role != 'superadmin' THEN 1 ELSE 0 END) AS total_users,
        SUM(CASE WHEN role = 'superadmin' THEN 1 ELSE 0 END) AS total_superadmins,
        SUM(CASE WHEN account_id IS NOT NULL OR status = 'contact' THEN 1 ELSE 0 END) AS total_clients
      FROM users
    `);

    // 2. Reminder counts
    const [reminderStats] = await pool.execute(`
      SELECT
        COUNT(*) AS total_reminders,
        SUM(CASE WHEN status IN ('scheduled', 'active', 'due_today') THEN 1 ELSE 0 END) AS active_reminders,
        SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed_reminders,
        SUM(CASE WHEN status = 'overdue' THEN 1 ELSE 0 END) AS overdue_reminders
      FROM reminders
    `);

    // 3. Notification log stats
    const [logStats] = await pool.execute(`
      SELECT
        COUNT(*) AS total_notifications,
        SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) AS sent_notifications,
        SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed_notifications,
        SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_notifications
      FROM notification_logs
    `);

    // 4. Breakdown by channel
    const [channelBreakdown] = await pool.execute(`
      SELECT
        channel,
        COUNT(*) AS total,
        SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) AS sent,
        SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed
      FROM notification_logs
      GROUP BY channel
    `);

    const channelMap = {
      push: { total: 0, sent: 0, failed: 0 },
      email: { total: 0, sent: 0, failed: 0 },
      sms: { total: 0, sent: 0, failed: 0 },
    };

    for (const row of channelBreakdown) {
      if (channelMap[row.channel]) {
        channelMap[row.channel] = {
          total: Number(row.total),
          sent: Number(row.sent || 0),
          failed: Number(row.failed || 0),
        };
      }
    }

    const u = userStats[0];
    const r = reminderStats[0];
    const l = logStats[0];

    const metrics = {
      accounts: {
        total: Number(u.total_accounts || 0),
        users: Number(u.total_users || 0),
        clients: Number(u.total_clients || 0),
        superadmins: Number(u.total_superadmins || 0),
      },
      reminders: {
        total: Number(r.total_reminders || 0),
        active: Number(r.active_reminders || 0),
        completed: Number(r.completed_reminders || 0),
        overdue: Number(r.overdue_reminders || 0),
      },
      notifications: {
        total: Number(l.total_notifications || 0),
        sent: Number(l.sent_notifications || 0),
        failed: Number(l.failed_notifications || 0),
        pending: Number(l.pending_notifications || 0),
        byChannel: channelMap,
      },
    };

    return success(res, { metrics });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/admin/channels/status
 * Reports system-level configuration & live readiness of Push, Email (SMTP), and SMS channels.
 */
export async function getChannelsStatus(_req, res, next) {
  try {
    const emailVerify = await emailChannel.verifyConnection();

    return success(res, {
      channels: {
        push: {
          configured: pushChannel.isLive,
          mode: pushChannel.isLive ? 'live' : 'console_fallback',
          subject: env.VAPID_SUBJECT || null,
          publicKeyPreview: env.VAPID_PUBLIC_KEY
            ? `${env.VAPID_PUBLIC_KEY.slice(0, 12)}...${env.VAPID_PUBLIC_KEY.slice(-6)}`
            : null,
        },
        email: {
          configured: emailChannel.isLive,
          mode: emailVerify.mode,
          verified: emailVerify.ok,
          message: emailVerify.message,
          host: env.SMTP_HOST || null,
          port: env.SMTP_PORT,
          from: env.EMAIL_FROM || null,
        },
        sms: {
          configured: smsChannel.isLive,
          mode: smsChannel.isLive ? 'live' : 'console_fallback',
          gatewayUrl: env.SMS_GATEWAY_URL || null,
          senderId: env.SMS_FROM || 'REMIND',
        },
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/admin/channels/test
 * Dispatches a live diagnostic test notification across a selected channel.
 */
export async function sendTestChannelNotification(req, res, next) {
  try {
    const { channel, recipient, message } = req.body;
    const bodyText =
      message?.trim() ||
      `Diagnostic test alert triggered by Superadmin at ${new Date().toISOString()}.`;

    // Look up current admin's email/phone if target recipient is omitted
    const [adminRows] = await pool.execute(
      `SELECT id, email, phone FROM users WHERE id = ?`,
      [req.user.id],
    );
    const adminUser = adminRows[0];

    let target = recipient?.trim();
    if (!target) {
      if (channel === 'push') target = String(req.user.id);
      if (channel === 'email') target = adminUser?.email;
      if (channel === 'sms') target = adminUser?.phone;
    }

    if (!target) {
      return res.status(400).json({
        success: false,
        error: {
          message: `No target ${channel === 'email' ? 'email address' : 'phone number'} provided or configured on your profile.`,
          code: 'MISSING_RECIPIENT',
        },
      });
    }

    let result;
    if (channel === 'push') {
      result = await pushChannel.send({
        recipient: target,
        subject: 'System Push Diagnostics Test',
        body: bodyText,
        metadata: { diagnostic: true },
      });
    } else if (channel === 'email') {
      result = await emailChannel.send({
        recipient: target,
        subject: 'System Email Diagnostics Test',
        body: bodyText,
        metadata: { diagnostic: true },
      });
    } else if (channel === 'sms') {
      result = await smsChannel.send({
        recipient: target,
        subject: 'SMS Test',
        body: bodyText,
        metadata: { diagnostic: true },
      });
    }

    return success(res, {
      channel,
      recipient: target,
      delivered: Boolean(result?.success),
      mode:
        (channel === 'push' && !pushChannel.isLive) ||
        (channel === 'email' && !emailChannel.isLive) ||
        (channel === 'sms' && !smsChannel.isLive)
          ? 'console_fallback'
          : 'live',
      messageId: result?.messageId || null,
      error: result?.error || null,
    });
  } catch (err) {
    next(err);
  }
}
