import { Router } from 'express';
import {
  getAccounts,
  updateAccountChannels,
  getSystemLogs,
  getPlatformMetrics,
  getChannelsStatus,
  sendTestChannelNotification,
  adminAccountsQuerySchema,
  adminAccountIdParamSchema,
  adminUpdateChannelsSchema,
  adminLogsQuerySchema,
  adminTestChannelSchema,
} from '../controllers/adminController.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { apiLimiter } from '../middleware/rateLimiter.js';

const router = Router();

// All admin routes require authentication, superadmin role, and rate limiting
router.use(authenticate, requireRole('superadmin'), apiLimiter);

router.get('/accounts', validate({ query: adminAccountsQuerySchema }), getAccounts);
router.patch(
  '/accounts/:id/channels',
  validate({ params: adminAccountIdParamSchema, body: adminUpdateChannelsSchema }),
  updateAccountChannels,
);
router.get('/logs', validate({ query: adminLogsQuerySchema }), getSystemLogs);
router.get('/metrics', getPlatformMetrics);
router.get('/channels/status', getChannelsStatus);
router.post('/channels/test', validate({ body: adminTestChannelSchema }), sendTestChannelNotification);

export default router;
