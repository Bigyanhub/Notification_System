import pushChannel from './pushChannel.js';
import emailChannel from './emailChannel.js';
import smsChannel from './smsChannel.js';

export const channels = {
  push: pushChannel,
  email: emailChannel,
  sms: smsChannel,
};

/**
 * Returns the channel adapter instance by name.
 *
 * @param {'push'|'email'|'sms'} channelName
 * @returns {import('./channelInterface.js').NotificationChannel}
 */
export function getChannel(channelName) {
  const channel = channels[channelName];
  if (!channel) {
    throw new Error(`Unknown channel: ${channelName}`);
  }
  return channel;
}

export { pushChannel, emailChannel, smsChannel };
export default channels;
