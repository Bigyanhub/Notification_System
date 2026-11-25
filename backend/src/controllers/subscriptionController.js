import { z } from 'zod';
import pool from '../config/db.js';
import { success } from '../utils/response.js';
import env from '../config/env.js';

// --------------- Validation Schemas ---------------

export const pushSubscribeSchema = z.object({
  endpoint: z.string().min(1, 'Endpoint is required'),
  keys: z.object({
    p256dh: z.string().min(1, 'p256dh key is required'),
    auth: z.string().min(1, 'auth key is required'),
  }),
  userAgent: z.string().max(255).optional().nullable(),
});

export const pushUnsubscribeSchema = z.object({
  endpoint: z.string().min(1, 'Endpoint is required'),
});

// --------------- Controllers ---------------

/**
 * POST /api/notifications/push/subscribe
 * Registers or updates a browser Web Push subscription for the authenticated user.
 */
export async function subscribePush(req, res, next) {
  try {
    const { endpoint, keys, userAgent } = req.body;
    const userId = req.user.id;

    // Check if subscription with this endpoint already exists for this user
    const [existing] = await pool.execute(
      `SELECT id FROM push_subscriptions WHERE user_id = ? AND endpoint = ?`,
      [userId, endpoint],
    );

    if (existing.length > 0) {
      await pool.execute(
        `UPDATE push_subscriptions
         SET p256dh = ?, auth = ?, user_agent = ?
         WHERE id = ?`,
        [keys.p256dh, keys.auth, userAgent || null, existing[0].id],
      );

      return success(res, {
        message: 'Push subscription updated successfully.',
        subscriptionId: existing[0].id,
      });
    }

    const [result] = await pool.execute(
      `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
       VALUES (?, ?, ?, ?, ?)`,
      [userId, endpoint, keys.p256dh, keys.auth, userAgent || null],
    );

    return success(
      res,
      {
        message: 'Push subscription saved successfully.',
        subscriptionId: result.insertId,
      },
      201,
    );
  } catch (err) {
    next(err);
  }
}

/**
 * DELETE /api/notifications/push/unsubscribe
 * Removes a browser Web Push subscription for the authenticated user.
 */
export async function unsubscribePush(req, res, next) {
  try {
    const { endpoint } = req.body;
    const userId = req.user.id;

    const [result] = await pool.execute(
      `DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?`,
      [userId, endpoint],
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        error: {
          message: 'Push subscription not found.',
          code: 'NOT_FOUND',
        },
      });
    }

    return success(res, { message: 'Push subscription removed successfully.' });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/notifications/push/vapid-key
 * Returns the public VAPID key so frontend clients can subscribe via the PushManager API.
 */
export async function getVapidPublicKey(_req, res) {
  return success(res, {
    publicKey: env.VAPID_PUBLIC_KEY || null,
  });
}
