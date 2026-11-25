import { Router } from 'express';
import {
  getClients,
  createClient,
  getClientById,
  updateClient,
  deleteClient,
  createClientSchema,
  updateClientSchema,
  clientIdParamSchema,
} from '../controllers/clientController.js';
import { authenticate } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { apiLimiter } from '../middleware/rateLimiter.js';

const router = Router();

// All client routes require authentication
router.use(authenticate, apiLimiter);

router.get('/', getClients);
router.post('/', validate({ body: createClientSchema }), createClient);
router.get('/:id', validate({ params: clientIdParamSchema }), getClientById);
router.put(
  '/:id',
  validate({ params: clientIdParamSchema, body: updateClientSchema }),
  updateClient,
);
router.delete('/:id', validate({ params: clientIdParamSchema }), deleteClient);

export default router;
