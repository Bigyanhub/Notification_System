import crypto from 'crypto';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import pool from '../config/db.js';
import { success, error as sendError } from '../utils/response.js';

export const forgotPasswordSchema = z.object({
  email: z.string().email('Valid email address is required').toLowerCase().trim(),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(1, 'Reset token is required'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters long'),
});

/**
 * Request a password reset link/token.
 * Does not disclose whether email exists for security.
 */
export async function forgotPassword(req, res) {
  const { email } = req.body;

  try {
    const [rows] = await pool.execute(
      'SELECT id, email, full_name FROM users WHERE email = ? AND account_id IS NULL',
      [email]
    );

    let rawToken = null;

    if (rows.length > 0) {
      const user = rows[0];
      rawToken = crypto.randomBytes(32).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

      // Invalidate any previously active tokens for this user
      await pool.execute(
        'UPDATE password_resets SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL',
        [user.id]
      );

      // Insert reset token valid for 1 hour
      await pool.execute(
        `INSERT INTO password_resets (user_id, token_hash, expires_at)
         VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 1 HOUR))`,
        [user.id, tokenHash]
      );
    }

    return success(res, {
      message: 'If this email is registered, a password reset link has been generated.',
      ...(process.env.NODE_ENV !== 'production' && rawToken ? { token: rawToken } : {}),
    });
  } catch (err) {
    console.error('Forgot password error:', err);
    return sendError(res, 'Unable to process password reset request', 500, 'INTERNAL_ERROR');
  }
}

/**
 * Reset password using a valid token.
 */
export async function resetPassword(req, res) {
  const { token, newPassword } = req.body;

  try {
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

    const [rows] = await pool.execute(
      `SELECT pr.id, pr.user_id, pr.expires_at, pr.used_at
       FROM password_resets pr
       WHERE pr.token_hash = ? AND pr.used_at IS NULL AND pr.expires_at > NOW()`,
      [tokenHash]
    );

    if (rows.length === 0) {
      return sendError(res, 'Invalid or expired password reset token', 400, 'INVALID_TOKEN');
    }

    const resetRecord = rows[0];
    const passwordHash = await bcrypt.hash(newPassword, 10);

    // Update user password and mark token as used
    await pool.execute('UPDATE users SET password_hash = ? WHERE id = ?', [
      passwordHash,
      resetRecord.user_id,
    ]);

    await pool.execute('UPDATE password_resets SET used_at = NOW() WHERE id = ?', [
      resetRecord.id,
    ]);

    return success(res, {
      message: 'Password has been successfully reset. You may now log in.',
    });
  } catch (err) {
    console.error('Reset password error:', err);
    return sendError(res, 'Unable to reset password', 500, 'INTERNAL_ERROR');
  }
}
