import { z } from 'zod';
import pool from '../config/db.js';
import { success } from '../utils/response.js';

// --------------- Validation Schemas ---------------

export const createClientSchema = z.object({
  fullName: z.string().min(2, 'Full name must be at least 2 characters').max(120),
  email: z.string().email('Invalid email address').max(255),
  phone: z.string().max(30).optional().nullable(),
  timezone: z.string().max(50).default('Asia/Kathmandu'),
});

export const updateClientSchema = z.object({
  fullName: z.string().min(2, 'Full name must be at least 2 characters').max(120).optional(),
  email: z.string().email('Invalid email address').max(255).optional(),
  phone: z.string().max(30).optional().nullable(),
  timezone: z.string().max(50).optional(),
});

export const clientIdParamSchema = z.object({
  id: z.coerce.number().int().positive('Invalid client ID'),
});

// --------------- Controllers ---------------

/**
 * GET /api/clients
 * Returns all client contacts owned by the authenticated user.
 */
export async function getClients(req, res, next) {
  try {
    const [clients] = await pool.execute(
      `SELECT id, account_id, full_name, email, phone, role, status, timezone,
              is_email_channel_enabled, is_sms_channel_enabled, created_at, updated_at
       FROM users
       WHERE account_id = ? AND status = 'contact'
       ORDER BY full_name ASC`,
      [req.user.id],
    );

    return success(res, { clients });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/clients
 * Adds a new client contact owned by the authenticated user.
 */
export async function createClient(req, res, next) {
  try {
    const { fullName, email, phone, timezone } = req.body;

    // Check if email already exists among this owner's contacts
    const [existing] = await pool.execute(
      `SELECT id FROM users WHERE email = ? AND account_id = ?`,
      [email, req.user.id],
    );

    if (existing.length > 0) {
      return res.status(409).json({
        success: false,
        error: {
          message: 'You already have a client contact registered with this email.',
          code: 'EMAIL_EXISTS',
        },
      });
    }

    const [result] = await pool.execute(
      `INSERT INTO users (account_id, full_name, email, phone, password_hash, role, status, timezone)
       VALUES (?, ?, ?, ?, NULL, 'user', 'contact', ?)`,
      [req.user.id, fullName, email, phone || null, timezone || 'Asia/Kathmandu'],
    );

    const [rows] = await pool.execute(
      `SELECT id, account_id, full_name, email, phone, role, status, timezone,
              is_email_channel_enabled, is_sms_channel_enabled, created_at
       FROM users WHERE id = ?`,
      [result.insertId],
    );

    return success(res, { client: rows[0] }, 201);
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/clients/:id
 * Fetches a single client contact scoped to the authenticated owner.
 */
export async function getClientById(req, res, next) {
  try {
    const clientId = req.params.id;

    const [rows] = await pool.execute(
      `SELECT id, account_id, full_name, email, phone, role, status, timezone,
              is_email_channel_enabled, is_sms_channel_enabled, created_at, updated_at
       FROM users
       WHERE id = ? AND account_id = ? AND status = 'contact'`,
      [clientId, req.user.id],
    );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: {
          message: 'Client not found.',
          code: 'NOT_FOUND',
        },
      });
    }

    return success(res, { client: rows[0] });
  } catch (err) {
    next(err);
  }
}

/**
 * PUT /api/clients/:id
 * Updates a client contact scoped to the authenticated owner.
 */
export async function updateClient(req, res, next) {
  try {
    const clientId = req.params.id;
    const { fullName, email, phone, timezone } = req.body;

    // Verify ownership
    const [existing] = await pool.execute(
      `SELECT id, full_name, email, phone, timezone
       FROM users
       WHERE id = ? AND account_id = ? AND status = 'contact'`,
      [clientId, req.user.id],
    );

    if (existing.length === 0) {
      return res.status(404).json({
        success: false,
        error: {
          message: 'Client not found.',
          code: 'NOT_FOUND',
        },
      });
    }

    const current = existing[0];

    // If changing email, check uniqueness within this owner's client contacts
    if (email && email !== current.email) {
      const [emailCheck] = await pool.execute(
        `SELECT id FROM users WHERE email = ? AND account_id = ? AND id != ?`,
        [email, req.user.id, clientId],
      );

      if (emailCheck.length > 0) {
        return res.status(409).json({
          success: false,
          error: {
            message: 'You already have another client contact with this email.',
            code: 'EMAIL_EXISTS',
          },
        });
      }
    }

    const updatedFullName = fullName !== undefined ? fullName : current.full_name;
    const updatedEmail = email !== undefined ? email : current.email;
    const updatedPhone = phone !== undefined ? phone : current.phone;
    const updatedTimezone = timezone !== undefined ? timezone : current.timezone;

    await pool.execute(
      `UPDATE users
       SET full_name = ?, email = ?, phone = ?, timezone = ?
       WHERE id = ? AND account_id = ? AND status = 'contact'`,
      [updatedFullName, updatedEmail, updatedPhone, updatedTimezone, clientId, req.user.id],
    );

    const [updated] = await pool.execute(
      `SELECT id, account_id, full_name, email, phone, role, status, timezone,
              is_email_channel_enabled, is_sms_channel_enabled, created_at, updated_at
       FROM users WHERE id = ?`,
      [clientId],
    );

    return success(res, { client: updated[0] });
  } catch (err) {
    next(err);
  }
}

/**
 * DELETE /api/clients/:id
 * Deletes a client contact scoped to the authenticated owner.
 */
export async function deleteClient(req, res, next) {
  try {
    const clientId = req.params.id;

    // Verify ownership
    const [existing] = await pool.execute(
      `SELECT id FROM users WHERE id = ? AND account_id = ? AND status = 'contact'`,
      [clientId, req.user.id],
    );

    if (existing.length === 0) {
      return res.status(404).json({
        success: false,
        error: {
          message: 'Client not found.',
          code: 'NOT_FOUND',
        },
      });
    }

    await pool.execute(
      `DELETE FROM users WHERE id = ? AND account_id = ? AND status = 'contact'`,
      [clientId, req.user.id],
    );

    return success(res, { message: 'Client deleted successfully.' });
  } catch (err) {
    next(err);
  }
}
