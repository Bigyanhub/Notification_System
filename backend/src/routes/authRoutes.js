import { Router } from 'express';
import {
  register,
  login,
  verifyEmail,
  resendVerification,
  getMe,
  updateMe,
  registerSchema,
  loginSchema,
  verifyEmailSchema,
  resendVerificationSchema,
  updateProfileSchema,
} from '../controllers/authController.js';
import {
  forgotPassword,
  resetPassword,
  forgotPasswordSchema,
  resetPasswordSchema,
} from '../controllers/passwordResetController.js';
import { validate } from '../middleware/validate.js';
import { authenticate } from '../middleware/auth.js';
import { authLimiter, verificationLimiter } from '../middleware/rateLimiter.js';

const router = Router();

// Public routes — rate-limited to prevent brute force
router.post('/register',            authLimiter,         validate({ body: registerSchema }),           register);
router.post('/login',               authLimiter,         validate({ body: loginSchema }),              login);
router.post('/verify-email',        verificationLimiter, validate({ body: verifyEmailSchema }),        verifyEmail);
router.post('/resend-verification', verificationLimiter, validate({ body: resendVerificationSchema }), resendVerification);

// Password Reset endpoints
router.post('/forgot-password', authLimiter, validate({ body: forgotPasswordSchema }), forgotPassword);
router.post('/reset-password',  authLimiter, validate({ body: resetPasswordSchema }),  resetPassword);

// Protected profile routes — requires valid JWT
router.get('/me', authenticate, getMe);
router.put('/me', authenticate, validate({ body: updateProfileSchema }), updateMe);

export default router;
