import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { IANAZone } from 'luxon';
import pool from '../config/db.js';
import env from '../config/env.js';
import emailChannel from '../channels/emailChannel.js';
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
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(120),
  email: z.string().trim().toLowerCase().email('Invalid email address').max(255),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  phone: z.string().trim().max(30).optional().nullable(),
  timezone: timezoneSchema.default('Asia/Kathmandu'),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Invalid email address'),
  password: z.string().min(1, 'Password is required'),
});

export const verifyEmailSchema = z.object({
  token: z.string().trim().min(1, 'Verification token is required').max(255),
});

export const resendVerificationSchema = z.object({
  email: z.string().trim().toLowerCase().email('Invalid email address').max(255),
});

export const updateProfileSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(120).optional(),
    phone: z.string().trim().max(30).optional().nullable(),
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
const VERIFICATION_TOKEN_TTL_HOURS = 24;
const RESEND_COOLDOWN_SECONDS = 60;

const SAFE_USER_COLUMNS = `
  id, full_name, email, phone, role, status, email_verified_at, timezone,
  is_email_channel_enabled, is_sms_channel_enabled, created_at, updated_at
`;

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

function hashVerificationToken(rawToken) {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function getFrontendBaseUrl() {
  const configured = env.FRONTEND_URL || env.CORS_ORIGIN.split(',')[0].trim();
  return (configured || 'http://localhost:5173').replace(/\/+$/, '');
}

/**
 * Invalidates prior unused tokens, stores a fresh hashed verification token,
 * and dispatches the verification link email.
 */
async function createAndSendVerification({ userId, fullName, email }) {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashVerificationToken(rawToken);

  await pool.execute(
    'UPDATE email_verifications SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL',
    [userId],
  );

  await pool.execute(
    `INSERT INTO email_verifications (user_id, token_hash, expires_at)
     VALUES (?, ?, DATE_ADD(NOW(), INTERVAL ? HOUR))`,
    [userId, tokenHash, VERIFICATION_TOKEN_TTL_HOURS],
  );

  const verifyUrl = `${getFrontendBaseUrl()}/verify-email?token=${encodeURIComponent(rawToken)}`;

  const mailResult = await emailChannel.send({
    recipient: email,
    subject: 'Verify your email address',
    body:
      `Hi ${fullName},\n\n` +
      `Thank you for registering with Notification & Reminder System. ` +
      `Please verify your email address using the link below (valid for ${VERIFICATION_TOKEN_TTL_HOURS} hours):\n\n` +
      `${verifyUrl}\n\n` +
      `If you did not create this account, you can safely ignore this email.`,
    metadata: {
      actionUrl: verifyUrl,
      actionLabel: 'Verify Email Address',
    },
  });

  return { rawToken, verifyUrl, mailResult };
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
      'SELECT id, email_verified_at FROM users WHERE email = ? AND account_id IS NULL',
      [email],
    );

    if (existing.length > 0) {
      const isVerified = Boolean(existing[0].email_verified_at);
      return res.status(409).json({
        success: false,
        error: {
          message: isVerified
            ? 'An account with this email already exists.'
            : 'An unverified account with this email already exists. Please check your inbox or resend the verification link.',
          code: isVerified ? 'EMAIL_EXISTS' : 'EMAIL_UNVERIFIED',
        },
      });
    }

    // Hash password
    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);

    // Insert primary user with email_verified_at = NULL until verified
    let insertId;
    try {
      const [result] = await pool.execute(
        `INSERT INTO users (full_name, email, password_hash, phone, timezone, role, status, email_verified_at)
         VALUES (?, ?, ?, ?, ?, 'user', 'active', NULL)`,
        [fullName, email, passwordHash, phone || null, timezone],
      );
      insertId = result.insertId;
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY' || err.errno === 1062) {
        return res.status(409).json({
          success: false,
          error: {
            message: 'An account with this email already exists.',
            code: 'EMAIL_EXISTS',
          },
        });
      }
      throw err;
    }

    // Issue token and dispatch verification email
    const { rawToken, mailResult } = await createAndSendVerification({
      userId: insertId,
      fullName,
      email,
    });

    if (!mailResult.success) {
      // Remove unverified user so transient SMTP failure doesn't strand the email
      await pool.execute('DELETE FROM users WHERE id = ?', [insertId]);
      return res.status(503).json({
        success: false,
        error: {
          message: 'Unable to send verification email right now. Please try again shortly.',
          code: 'EMAIL_DELIVERY_FAILED',
        },
      });
    }

    // Fetch created user (without password_hash)
    const [rows] = await pool.execute(
      `SELECT ${SAFE_USER_COLUMNS} FROM users WHERE id = ?`,
      [insertId],
    );

    return success(
      res,
      {
        requiresVerification: true,
        email: rows[0].email,
        user: rows[0],
        message: 'Account created! Please check your email and click the verification link to activate your account.',
        ...(env.NODE_ENV !== 'production' ? { verificationToken: rawToken } : {}),
      },
      201,
    );
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/auth/verify-email
 */
export async function verifyEmail(req, res, next) {
  const { token } = req.body;
  const tokenHash = hashVerificationToken(token);
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    const [rows] = await conn.execute(
      `SELECT ev.id, ev.user_id, ev.used_at,
              (ev.expires_at <= NOW()) AS is_expired,
              u.status, u.email_verified_at
       FROM email_verifications ev
       JOIN users u ON u.id = ev.user_id
       WHERE ev.token_hash = ?
       LIMIT 1
       FOR UPDATE`,
      [tokenHash],
    );

    if (rows.length === 0) {
      await conn.rollback();
      return res.status(400).json({
        success: false,
        error: {
          message: 'Invalid verification link.',
          code: 'INVALID_VERIFICATION_TOKEN',
        },
      });
    }

    const record = rows[0];

    if (record.used_at) {
      await conn.rollback();
      if (record.email_verified_at) {
        return success(res, {
          alreadyVerified: true,
          message: 'Your email address is already verified. You can sign in now.',
        });
      }
      return res.status(400).json({
        success: false,
        error: {
          message: 'This verification link is no longer valid. Please use the latest verification link sent to your email.',
          code: 'INVALID_VERIFICATION_TOKEN',
        },
      });
    }

    if (record.is_expired) {
      await conn.rollback();
      return res.status(400).json({
        success: false,
        error: {
          message: 'This verification link has expired. Please request a new verification email.',
          code: 'VERIFICATION_TOKEN_EXPIRED',
        },
      });
    }

    if (record.status === 'suspended') {
      await conn.rollback();
      return res.status(403).json({
        success: false,
        error: {
          message: 'Your account has been suspended. Contact support.',
          code: 'ACCOUNT_SUSPENDED',
        },
      });
    }

    await conn.execute(
      'UPDATE users SET email_verified_at = COALESCE(email_verified_at, NOW()) WHERE id = ?',
      [record.user_id],
    );

    await conn.execute(
      'UPDATE email_verifications SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL',
      [record.user_id],
    );

    await conn.commit();

    const [userRows] = await pool.execute(
      `SELECT ${SAFE_USER_COLUMNS} FROM users WHERE id = ?`,
      [record.user_id],
    );

    const user = userRows[0];
    const authToken = signToken(user);

    return success(res, {
      verified: true,
      user,
      token: authToken,
      message: 'Email verified successfully! Your account is now active.',
    });
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
}

/**
 * POST /api/auth/resend-verification
 */
export async function resendVerification(req, res, next) {
  try {
    const { email } = req.body;

    const [rows] = await pool.execute(
      `SELECT id, full_name, email, status, email_verified_at
       FROM users
       WHERE email = ? AND account_id IS NULL AND status != 'contact'`,
      [email],
    );

    let devToken = null;

    if (rows.length > 0) {
      const user = rows[0];
      if (!user.email_verified_at && user.status !== 'suspended') {
        if (env.NODE_ENV !== 'test') {
          const [recent] = await pool.execute(
            `SELECT TIMESTAMPDIFF(SECOND, created_at, NOW()) AS seconds_ago
             FROM email_verifications
             WHERE user_id = ?
             ORDER BY id DESC
             LIMIT 1`,
            [user.id],
          );
          if (recent.length > 0 && recent[0].seconds_ago < RESEND_COOLDOWN_SECONDS) {
            const waitSeconds = Math.max(1, RESEND_COOLDOWN_SECONDS - Number(recent[0].seconds_ago));
            return res.status(429).json({
              success: false,
              error: {
                message: `Please wait ${waitSeconds} seconds before requesting another verification email.`,
                code: 'RESEND_COOLDOWN',
              },
            });
          }
        }

        const { rawToken, mailResult } = await createAndSendVerification({
          userId: user.id,
          fullName: user.full_name,
          email: user.email,
        });

        if (!mailResult.success) {
          return res.status(503).json({
            success: false,
            error: {
              message: 'Unable to send verification email right now. Please try again shortly.',
              code: 'EMAIL_DELIVERY_FAILED',
            },
          });
        }

        devToken = rawToken;
      }
    }

    return success(res, {
      message: 'If an unverified account exists for this email, a new verification link has been sent.',
      ...(env.NODE_ENV !== 'production' && devToken ? { verificationToken: devToken } : {}),
    });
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
      `SELECT id, full_name, email, phone, password_hash, role, status, email_verified_at,
              timezone, is_email_channel_enabled, is_sms_channel_enabled, created_at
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

    // Require email verification before issuing a session token
    if (!user.email_verified_at) {
      return res.status(403).json({
        success: false,
        error: {
          message: 'Please verify your email address before signing in.',
          code: 'EMAIL_NOT_VERIFIED',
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
      `SELECT ${SAFE_USER_COLUMNS} FROM users WHERE id = ?`,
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
      `SELECT ${SAFE_USER_COLUMNS} FROM users WHERE id = ?`,
      [req.user.id],
    );

    return success(res, { user: updatedRows[0] });
  } catch (err) {
    next(err);
  }
}
