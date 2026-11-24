import { Router } from 'express';
import { register, login, getMe, registerSchema, loginSchema } from '../controllers/authController.js';
import {
  forgotPassword,
  resetPassword,
  forgotPasswordSchema,
  resetPasswordSchema,
} from '../controllers/passwordResetController.js';
import { validate } from '../middleware/validate.js';
import { authenticate } from '../middleware/auth.js';
import { authLimiter } from '../middleware/rateLimiter.js';

const router = Router();

// Public routes — rate-limited to prevent brute force
router.post('/register', authLimiter, validate({ body: registerSchema }), register);
router.post('/login',    authLimiter, validate({ body: loginSchema }),    login);

// Password Reset endpoints
router.post('/forgot-password', authLimiter, validate({ body: forgotPasswordSchema }), forgotPassword);
router.post('/reset-password',  authLimiter, validate({ body: resetPasswordSchema }),  resetPassword);

// Protected route — requires valid JWT
router.get('/me', authenticate, getMe);

export default router;
