import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import pool from '../config/db.js';
import env from '../config/env.js';
import { success } from '../utils/response.js';

// --------------- Validation Schemas ---------------

export const registerSchema = z.object({
  fullName: z.string().min(2, 'Full name must be at least 2 characters').max(120),
  email: z.string().email('Invalid email address').max(255),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  phone: z.string().max(30).optional(),
  timezone: z.string().max(50).default('Asia/Kathmandu'),
});

export const loginSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: z.string().min(1, 'Password is required'),
});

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
 * Sanitize a user row — strip password_hash and other internal fields.
 */
function sanitizeUser(row) {
  const { password_hash, ...safe } = row;
  return safe;
}

// --------------- Controllers ---------------

/**
 * POST /api/auth/register
 */
export async function register(req, res, next) {
  try {
    const { fullName, email, password, phone, timezone } = req.body;

    // Check if email already exists
    const [existing] = await pool.execute(
      'SELECT id FROM users WHERE email = ?',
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

    // Insert user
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

    // Fetch user WITH password_hash for comparison
    const [rows] = await pool.execute(
      `SELECT id, full_name, email, phone, password_hash, role, status, timezone,
              is_email_channel_enabled, is_sms_channel_enabled,
              created_at
       FROM users WHERE email = ? AND status != 'contact'`,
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
