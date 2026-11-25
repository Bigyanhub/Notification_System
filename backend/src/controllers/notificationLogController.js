import { z } from 'zod';
import { getUserLogs } from '../services/loggerService.js';
import { success } from '../utils/response.js';

export const logQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  channel: z.enum(['push', 'email', 'sms']).optional(),
  status: z.enum(['pending', 'sent', 'failed']).optional(),
});

/**
 * GET /api/notifications/logs
 * Returns paginated delivery audit logs scoped to reminders owned by the authenticated user
 * or where the authenticated user is the recipient.
 */
export async function getNotificationLogs(req, res, next) {
  try {
    const { page, limit, channel, status } = req.query;

    const result = await getUserLogs({
      userId: req.user.id,
      page,
      limit,
      channel,
      status,
    });

    return success(res, result);
  } catch (err) {
    next(err);
  }
}
