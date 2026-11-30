import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { IANAZone } from 'luxon';
import pool from '../config/db.js';
import env from '../config/env.js';
import { success } from '../utils/response.js';
import { computeTriggerAtUtc } from '../utils/dateEngine.js';

// --------------- Validation Schemas ---------------

const timezoneSchema = z
  .string()
  .max(50)
  .refine((tz) => IANAZone.isValidZone(tz), {
    message: 'Invalid IANA timezone (e.g. Asia/Kathmandu, UTC, America/New_York)',
  });

export const registerSchema = z.object({
  fullName: z.string().min(2, 'Full name must be at least 2 characters').max(120),
  email: z.string().email('Invalid email address').max(255),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  phone: z.string().max(30).optional().nullable(),
  timezone: timezoneSchema.default('Asia/Kathmandu'),
});

export const loginSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: z.string().min(1, 'Password is required'),
});

export const updateProfileSchema = z
  .object({
    fullName: z.string().min(2, 'Full name must be at least 2 characters').max(120).optional(),
    phone: z.string().max(30).optional().nullable(),
    timezone: timezoneSchema.optional(),
  })
  .refine(
    (data) =>
      data.fullName !== undefined || data.phone !== undefined || data.timezone !== undefined,
    { message: 'Provide at least one profile field to update.' },
  );

// --------------- Helpers ---------------

const SALT_ROUNDS = 10;
const TOKEN_EXPIRY = '7d';

/**
 * Sign a JWT with minimal payload: { id, role }.
 */
function signToken(user) {
  return jwt.sign(
    { id: user.id, role: user.role },
    env.JWT_SECRET,
    { expiresIn: TOKEN_EXPIRY },
  );
}

/**
 * Sanitize a user row — strip password_hash and internal generated fields.
 */
function sanitizeUser(row) {
  const { password_hash, scope_account_id, ...safe } = row;
  return safe;
}

// --------------- Controllers ---------------

/**
 * POST /api/auth/register
 */
export async function register(req, res, next) {
  try {
    const { fullName, email, password, phone, timezone } = req.body;

    // Check if a primary account with this email already exists
    const [existing] = await pool.execute(
      'SELECT id FROM users WHERE email = ? AND account_id IS NULL',
      [email],
    );

    if (existing.length > 0) {
      return res.status(409).json({
        success: false,
        error: {
          message: 'An account with this email already exists.',
          code: 'EMAIL_EXISTS',
        },
      });
    }

    // Hash password
    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);

    // Insert primary user
    const [result] = await pool.execute(
      `INSERT INTO users (full_name, email, password_hash, phone, timezone, role, status)
       VALUES (?, ?, ?, ?, ?, 'user', 'active')`,
      [fullName, email, passwordHash, phone || null, timezone],
    );

    // Fetch the created user (without password_hash)
    const [rows] = await pool.execute(
      `SELECT id, full_name, email, phone, role, status, timezone,
              is_email_channel_enabled, is_sms_channel_enabled,
              created_at
       FROM users WHERE id = ?`,
      [result.insertId],
    );

    const user = rows[0];
    const token = signToken(user);

    return success(res, { user, token }, 201);
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/auth/login
 */
export async function login(req, res, next) {
  try {
    const { email, password } = req.body;

    // Fetch primary user WITH password_hash for comparison
    const [rows] = await pool.execute(
      `SELECT id, full_name, email, phone, password_hash, role, status, timezone,
              is_email_channel_enabled, is_sms_channel_enabled,
              created_at
       FROM users WHERE email = ? AND account_id IS NULL AND status != 'contact'`,
      [email],
    );

    if (rows.length === 0) {
      return res.status(401).json({
        success: false,
        error: {
          message: 'Invalid email or password.',
          code: 'INVALID_CREDENTIALS',
        },
      });
    }

    const user = rows[0];

    // Compare password
    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        error: {
          message: 'Invalid email or password.',
          code: 'INVALID_CREDENTIALS',
        },
      });
    }

    // Check if account is suspended
    if (user.status === 'suspended') {
      return res.status(403).json({
        success: false,
        error: {
          message: 'Your account has been suspended. Contact support.',
          code: 'ACCOUNT_SUSPENDED',
        },
      });
    }

    const token = signToken(user);

    return success(res, { user: sanitizeUser(user), token });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/auth/me
 */
export async function getMe(req, res, next) {
  try {
    const [rows] = await pool.execute(
      `SELECT id, full_name, email, phone, role, status, timezone,
              is_email_channel_enabled, is_sms_channel_enabled,
              created_at, updated_at
       FROM users WHERE id = ?`,
      [req.user.id],
    );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: {
          message: 'User not found.',
          code: 'NOT_FOUND',
        },
      });
    }

    return success(res, { user: rows[0] });
  } catch (err) {
    next(err);
  }
}

/**
 * PUT /api/auth/me
 * Updates the authenticated user's profile fields (fullName, phone, timezone).
 */
export async function updateMe(req, res, next) {
  try {
    const { fullName, phone, timezone } = req.body;

    const [rows] = await pool.execute(
      `SELECT id, full_name, phone, timezone FROM users WHERE id = ?`,
      [req.user.id],
    );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: {
          message: 'User not found.',
          code: 'NOT_FOUND',
        },
      });
    }

    const current = rows[0];
    const nextFullName = fullName !== undefined ? fullName : current.full_name;
    const nextPhone = phone !== undefined ? (phone || null) : current.phone;
    const nextTimezone = timezone !== undefined ? timezone : current.timezone;

    await pool.execute(
      `UPDATE users SET full_name = ?, phone = ?, timezone = ? WHERE id = ?`,
      [nextFullName, nextPhone, nextTimezone, req.user.id],
    );

    // If user's timezone changed, recompute UTC next_trigger_at for active reminders
    if (timezone !== undefined && timezone !== current.timezone) {
      const [activeReminders] = await pool.execute(
        `SELECT id,
                DATE_FORMAT(next_reminder_date, '%Y-%m-%d') AS next_reminder_date,
                TIME_FORMAT(preferred_time, '%H:%i:%s') AS preferred_time
         FROM reminders
         WHERE user_id = ?
           AND next_reminder_date IS NOT NULL
           AND status IN ('scheduled', 'active', 'due_today', 'overdue')`,
        [req.user.id],
      );

      for (const rem of activeReminders) {
        const triggerAt = computeTriggerAtUtc(rem.next_reminder_date, rem.preferred_time, nextTimezone);
        await pool.execute(
          `UPDATE reminders SET next_trigger_at = ? WHERE id = ?`,
          [triggerAt, rem.id],
        );
      }
    }

    const [updatedRows] = await pool.execute(
      `SELECT id, full_name, email, phone, role, status, timezone,
              is_email_channel_enabled, is_sms_channel_enabled,
              created_at, updated_at
       FROM users WHERE id = ?`,
      [req.user.id],
    );

    return success(res, { user: updatedRows[0] });
  } catch (err) {
    next(err);
  }
}
