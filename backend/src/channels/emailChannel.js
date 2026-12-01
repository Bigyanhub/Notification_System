import nodemailer from 'nodemailer';
import { NotificationChannel } from './channelInterface.js';
import env from '../config/env.js';

function escapeHtml(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getSafeHttpUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

export class EmailChannel extends NotificationChannel {
  constructor() {
    super('email');
    this.isLive = Boolean(env.SMTP_HOST && env.SMTP_USER);

    if (this.isLive) {
      this.transporter = nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        secure: env.SMTP_PORT === 465,
        pool: true,
        maxConnections: 5,
        maxMessages: 100,
        auth: {
          user: env.SMTP_USER,
          pass: env.SMTP_PASS,
        },
      });
      console.log(`✅ [EmailChannel] Nodemailer initialized (pooled) with SMTP host: ${env.SMTP_HOST}`);
    } else {
      console.log('⚠️  [EmailChannel] SMTP credentials not configured in .env. Falling back to console logging.');
    }
  }

  /**
   * Verifies SMTP connection health when live credentials are configured.
   */
  async verifyConnection() {
    if (!this.isLive || !this.transporter) {
      return { ok: false, mode: 'console_fallback', message: 'SMTP credentials not configured in .env' };
    }
    try {
      await this.transporter.verify();
      return { ok: true, mode: 'live', message: `Connected to ${env.SMTP_HOST}:${env.SMTP_PORT}` };
    } catch (err) {
      return { ok: false, mode: 'live_error', message: err.message };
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
      const safeSubject = escapeHtml(subject);
      const safeBody = escapeHtml(body).replace(/\n/g, '<br />');
      const deadlineBadge = metadata.deadlineDate
        ? `<div style="display:inline-block;margin-top:12px;padding:6px 12px;background:#edf2f7;border-radius:6px;font-size:13px;color:#2d3748;"><strong>Deadline:</strong> ${escapeHtml(metadata.deadlineDate)}</div>`
        : '';
      const safeActionUrl = getSafeHttpUrl(metadata.actionUrl);
      const actionButton = safeActionUrl
        ? `
          <div style="margin-top:20px;">
            <a href="${escapeHtml(safeActionUrl)}" style="display:inline-block;padding:10px 20px;background:#4f46e5;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;border-radius:8px;">
              ${escapeHtml(metadata.actionLabel || 'Open Link')}
            </a>
            <p style="font-size:12px;color:#64748b;margin:12px 0 0 0;word-break:break-all;">
              If the button does not work, copy and paste this link into your browser:<br />
              <a href="${escapeHtml(safeActionUrl)}" style="color:#4f46e5;">${escapeHtml(safeActionUrl)}</a>
            </p>
          </div>
        `
        : '';

      const info = await this.transporter.sendMail({
        from: env.EMAIL_FROM || 'noreply@example.com',
        to: recipient,
        subject,
        text: body,
        html: `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 10px; background: #ffffff;">
            <div style="font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #4f46e5; margin-bottom: 8px;">Notification & Reminder System</div>
            <h2 style="color: #1e293b; margin: 0 0 12px 0; font-size: 18px;">${safeSubject}</h2>
            <p style="font-size: 15px; color: #475569; line-height: 1.6; margin: 0;">${safeBody}</p>
            ${deadlineBadge}
            ${actionButton}
            <hr style="border: none; border-top: 1px solid #f1f5f9; margin: 22px 0 14px 0;" />
            <p style="font-size: 12px; color: #94a3b8; margin: 0;">Automated alert sent by Notification & Reminder System.</p>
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
