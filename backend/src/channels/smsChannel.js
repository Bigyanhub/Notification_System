import { NotificationChannel } from './channelInterface.js';
import env from '../config/env.js';

export class SmsChannel extends NotificationChannel {
  constructor() {
    super('sms');
    this.isLive = Boolean(env.SMS_GATEWAY_URL && env.SMS_API_KEY);

    if (this.isLive) {
      console.log(`✅ [SmsChannel] SMS HTTP Gateway configured: ${env.SMS_GATEWAY_URL}`);
    } else {
      console.log('⚠️  [SmsChannel] SMS Gateway not configured in .env. Falling back to console logging.');
    }
  }

  /**
   * Dispatches an SMS notification via HTTP gateway or console fallback.
   *
   * @param {Object} options
   * @param {string} options.recipient - Target phone number
   * @param {string} options.subject - Short description
   * @param {string} options.body - Text message content
   * @param {Object} [options.metadata]
   * @returns {Promise<{ success: boolean, messageId: string, channel: string, error?: string }>}
   */
  async send({ recipient, subject, body, metadata = {} }) {
    if (!this.isLive) {
      const messageId = `mock-sms-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      console.log(
        `📱 [SmsChannel:Console] To: ${recipient}\n   Message: "${body}" (MessageId: ${messageId})`,
      );
      return { success: true, messageId, channel: 'sms' };
    }

    try {
      const response = await fetch(env.SMS_GATEWAY_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${env.SMS_API_KEY}`,
        },
        body: JSON.stringify({
          to: recipient,
          from: env.SMS_FROM || 'REMIND',
          message: body,
        }),
      });

      if (!response.ok) {
        throw new Error(`SMS Gateway responded with HTTP ${response.status}`);
      }

      const resData = await response.json().catch(() => ({}));

      return {
        success: true,
        messageId: resData.messageId || `sms-${Date.now()}`,
        channel: 'sms',
      };
    } catch (err) {
      console.error(`❌ [SmsChannel] Delivery failed to ${recipient}:`, err.message);
      return {
        success: false,
        messageId: `sms-failed-${Date.now()}`,
        error: err.message,
        channel: 'sms',
      };
    }
  }
}

export const smsChannel = new SmsChannel();
export default smsChannel;
