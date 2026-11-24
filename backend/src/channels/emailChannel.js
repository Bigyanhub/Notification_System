import nodemailer from 'nodemailer';
import { NotificationChannel } from './channelInterface.js';
import env from '../config/env.js';

export class EmailChannel extends NotificationChannel {
  constructor() {
    super('email');
    this.isLive = Boolean(env.SMTP_HOST && env.SMTP_USER);

    if (this.isLive) {
      this.transporter = nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        secure: env.SMTP_PORT === 465,
        auth: {
          user: env.SMTP_USER,
          pass: env.SMTP_PASS,
        },
      });
      console.log(`✅ [EmailChannel] Nodemailer initialized with SMTP host: ${env.SMTP_HOST}`);
    } else {
      console.log('⚠️  [EmailChannel] SMTP credentials not configured in .env. Falling back to console logging.');
    }
  }

  /**
   * Dispatches an email notification via SMTP, or logs to console if unconfigured.
   *
   * @param {Object} options
   * @param {string} options.recipient - Target email address
   * @param {string} options.subject - Email subject
   * @param {string} options.body - Plain text email content
   * @param {Object} [options.metadata]
   * @returns {Promise<{ success: boolean, messageId: string, channel: string, error?: string }>}
   */
  async send({ recipient, subject, body, metadata = {} }) {
    if (!this.isLive) {
      const messageId = `mock-email-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      console.log(
        `📧 [EmailChannel:Console] To: ${recipient}\n   Subject: "${subject}"\n   Body: "${body}" (MessageId: ${messageId})`,
      );
      return { success: true, messageId, channel: 'email' };
    }

    try {
      const info = await this.transporter.sendMail({
        from: env.EMAIL_FROM || 'noreply@example.com',
        to: recipient,
        subject,
        text: body,
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px;">
            <h2 style="color: #2b6cb0; margin-top: 0;">${subject}</h2>
            <p style="font-size: 16px; color: #4a5568; line-height: 1.5;">${body}</p>
            <hr style="border: none; border-top: 1px solid #edf2f7; margin: 20px 0;" />
            <p style="font-size: 12px; color: #a0aec0;">Notification & Reminder System</p>
          </div>
        `,
      });

      return {
        success: true,
        messageId: info.messageId,
        channel: 'email',
      };
    } catch (err) {
      console.error(`❌ [EmailChannel] Delivery failed to ${recipient}:`, err.message);
      return {
        success: false,
        messageId: `email-failed-${Date.now()}`,
        error: err.message,
        channel: 'email',
      };
    }
  }
}

export const emailChannel = new EmailChannel();
export default emailChannel;
