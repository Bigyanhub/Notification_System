import { Router } from 'express';
import {
  getCategories,
  createCategory,
  deleteCategory,
  createCategorySchema,
  categoryIdParamSchema,
} from '../controllers/categoryController.js';
import { authenticate } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { apiLimiter } from '../middleware/rateLimiter.js';

const router = Router();

// All category routes require authentication
router.use(authenticate, apiLimiter);

router.get('/', getCategories);
router.post('/', validate({ body: createCategorySchema }), createCategory);
router.delete('/:id', validate({ params: categoryIdParamSchema }), deleteCategory);

export default router;
