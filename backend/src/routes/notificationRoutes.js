import { Router } from 'express';
import {
  subscribePush,
  unsubscribePush,
  getVapidPublicKey,
  pushSubscribeSchema,
  pushUnsubscribeSchema,
} from '../controllers/subscriptionController.js';
import {
  getNotificationLogs,
  logQuerySchema,
} from '../controllers/notificationLogController.js';
import { authenticate } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { apiLimiter } from '../middleware/rateLimiter.js';

const router = Router();

// All notification endpoints require authentication and rate limiting
router.use(authenticate, apiLimiter);

// Web Push Subscriptions
router.get('/push/vapid-key', getVapidPublicKey);
router.post('/push/subscribe', validate({ body: pushSubscribeSchema }), subscribePush);
router.delete('/push/unsubscribe', validate({ body: pushUnsubscribeSchema }), unsubscribePush);

// Delivery Audit Logs & History (Stage 7)
router.get('/logs', validate({ query: logQuerySchema }), getNotificationLogs);

export default router;
