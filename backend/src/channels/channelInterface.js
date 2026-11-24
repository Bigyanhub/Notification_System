/**
 * Base abstract class defining the NotificationChannel contract.
 * All concrete channel adapters (Push, Email, SMS, Mock) must implement this interface.
 */
export class NotificationChannel {
  /**
   * @param {string} name - Channel identifier ('push', 'email', 'sms')
   */
  constructor(name) {
    this.name = name;
  }

  /**
   * Dispatches a notification across the channel.
   *
   * @param {Object} options
   * @param {string|number} options.recipient - Target email, phone number, or user ID
   * @param {string} options.subject - Short summary or notification title
   * @param {string} options.body - Main notification body content
   * @param {Object} [options.metadata] - Extra metadata (reminderId, userId, etc.)
   * @returns {Promise<{ success: boolean, messageId?: string, error?: string, channel: string }>}
   */
  async send(options) {
    throw new Error(`send() must be implemented by subclass for channel: ${this.name}`);
  }
}

export default NotificationChannel;
