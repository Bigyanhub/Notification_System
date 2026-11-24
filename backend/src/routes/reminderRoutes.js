import { Router } from 'express';
import {
  getReminders,
  createReminder,
  getReminderById,
  updateReminder,
  deleteReminder,
  updateReminderStatus,
  createReminderSchema,
  updateReminderSchema,
  reminderQuerySchema,
  reminderIdParamSchema,
  updateStatusSchema,
} from '../controllers/reminderController.js';
import { authenticate } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { apiLimiter } from '../middleware/rateLimiter.js';

const router = Router();

// All reminder routes require authentication and standard rate limiting
router.use(authenticate, apiLimiter);

router.get('/', validate({ query: reminderQuerySchema }), getReminders);
router.post('/', validate({ body: createReminderSchema }), createReminder);
router.get('/:id', validate({ params: reminderIdParamSchema }), getReminderById);
router.put(
  '/:id',
  validate({ params: reminderIdParamSchema, body: updateReminderSchema }),
  updateReminder,
);
router.delete('/:id', validate({ params: reminderIdParamSchema }), deleteReminder);
router.patch(
  '/:id/status',
  validate({ params: reminderIdParamSchema, body: updateStatusSchema }),
  updateReminderStatus,
);

export default router;
