import * as webpush from 'web-push';
import { NotificationChannel } from './channelInterface.js';
import env from '../config/env.js';
import pool from '../config/db.js';

export class PushChannel extends NotificationChannel {
  constructor() {
    super('push');
    this.isLive = Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);

    if (this.isLive) {
      webpush.setVapidDetails(
        env.VAPID_SUBJECT || 'mailto:support@example.com',
        env.VAPID_PUBLIC_KEY,
        env.VAPID_PRIVATE_KEY,
      );
      console.log('✅ [PushChannel] Web Push initialized with VAPID credentials.');
    } else {
      console.log('⚠️  [PushChannel] VAPID keys not configured in .env. Falling back to console logging.');
    }
  }

  /**
   * Dispatches web push notification to all active devices registered by the recipient user.
   *
   * @param {Object} options
   * @param {number|string} options.recipient - Recipient user_id
   * @param {string} options.subject - Push notification title
   * @param {string} options.body - Push notification body
   * @param {Object} [options.metadata]
   * @returns {Promise<{ success: boolean, messageId: string, channel: string, error?: string }>}
   */
  async send({ recipient, subject, body, metadata = {} }) {
    const userId = Number(recipient);

    // If not live VAPID configured, log to console
    if (!this.isLive) {
      const messageId = `mock-push-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      console.log(
        `🔔 [PushChannel:Console] User #${userId}: "${subject}"\n   Body: "${body}" (MessageId: ${messageId})`,
      );
      return { success: true, messageId, channel: 'push' };
    }

    try {
      // Query active push subscriptions for this user
      const [subs] = await pool.execute(
        `SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?`,
        [userId],
      );

      if (subs.length === 0) {
        console.log(`ℹ️  [PushChannel] No push subscriptions found for user #${userId}.`);
        return {
          success: true,
          messageId: `push-no-sub-${userId}`,
          channel: 'push',
        };
      }

      const payload = JSON.stringify({
        title: subject,
        body,
        data: metadata,
      });

      let sentCount = 0;
      await Promise.allSettled(
        subs.map(async (sub) => {
          try {
            await webpush.sendNotification(
              {
                endpoint: sub.endpoint,
                keys: { p256dh: sub.p256dh, auth: sub.auth },
              },
              payload,
            );
            sentCount++;
          } catch (err) {
            // If browser push service reports subscription expired or invalid (404/410), auto-prune
            if (err.statusCode === 404 || err.statusCode === 410) {
              await pool.execute(`DELETE FROM push_subscriptions WHERE id = ?`, [sub.id]);
              console.log(`🧹 [PushChannel] Pruned expired push subscription #${sub.id} for user #${userId}`);
            } else {
              console.error(`⚠️ [PushChannel] Error sending to endpoint #${sub.id}:`, err.message);
            }
          }
        }),
      );

      return {
        success: sentCount > 0,
        messageId: `push-${userId}-${Date.now()}`,
        channel: 'push',
      };
    } catch (err) {
      console.error(`❌ [PushChannel] Delivery failed for user #${userId}:`, err.message);
      return {
        success: false,
        messageId: `push-failed-${Date.now()}`,
        error: err.message,
        channel: 'push',
      };
    }
  }
}

export const pushChannel = new PushChannel();
export default pushChannel;
