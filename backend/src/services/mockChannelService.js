/**
 * Console-based stub for notification channels until Stage 6 implements real adapters.
 * Implements a unified interface for web push, email, and SMS notifications.
 */

class MockChannelService {
  /**
   * Generic send method matching the NotificationChannel interface.
   *
   * @param {Object} options
   * @param {'push'|'email'|'sms'} options.channel
   * @param {string|number} options.recipient - Target email, phone, or user ID
   * @param {string} options.subject - Short summary / title
   * @param {string} options.body - Message body content
   * @param {Object} [options.metadata] - Additional contextual data (reminder_id, user_id, etc.)
   * @returns {Promise<{ success: boolean, messageId: string, error?: string }>}
   */
  async send({ channel, recipient, subject, body, metadata = {} }) {
    const timestamp = new Date().toISOString();
    const messageId = `mock-${channel}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    console.log(
      `🔔 [MockChannel:${channel.toUpperCase()}] [${timestamp}]` +
        `\n   Recipient: ${recipient}` +
        `\n   Subject:   "${subject}"` +
        `\n   Body:      "${body}"` +
        (metadata.reminderId ? `\n   Reminder:  #${metadata.reminderId}` : '') +
        `\n   MessageId: ${messageId}`,
    );

    return {
      success: true,
      messageId,
    };
  }

  /**
   * Convenience wrapper for Web Push.
   */
  async sendWebPush({ recipientUserId, title, body, metadata = {} }) {
    return this.send({
      channel: 'push',
      recipient: `user#${recipientUserId}`,
      subject: title,
      body,
      metadata,
    });
  }

  /**
   * Convenience wrapper for Email.
   */
  async sendEmail({ recipientEmail, subject, body, metadata = {} }) {
    return this.send({
      channel: 'email',
      recipient: recipientEmail,
      subject,
      body,
      metadata,
    });
  }

  /**
   * Convenience wrapper for SMS.
   */
  async sendSMS({ recipientPhone, message, metadata = {} }) {
    return this.send({
      channel: 'sms',
      recipient: recipientPhone,
      subject: 'SMS Alert',
      body: message,
      metadata,
    });
  }
}

export const mockChannelService = new MockChannelService();
export default mockChannelService;
