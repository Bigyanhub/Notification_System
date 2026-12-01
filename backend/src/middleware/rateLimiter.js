import rateLimit from 'express-rate-limit';

/**
 * Rate limiter for authentication endpoints.
 * Prevents brute-force login/registration attacks.
 * Max 5 attempts per 15-minute window per IP.
 */
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5,
  skip: (req) => process.env.NODE_ENV === 'test' && !req.headers['x-test-ratelimit'],
  standardHeaders: true,  // Return rate limit info in `RateLimit-*` headers
  legacyHeaders: false,    // Disable `X-RateLimit-*` headers
  message: {
    success: false,
    error: {
      message: 'Too many attempts. Please try again after 15 minutes.',
      code: 'RATE_LIMITED',
    },
  },
});

/**
 * Rate limiter for email verification & resend endpoints.
 * Max 10 attempts per 15-minute window per IP.
 */
export const verificationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10,
  skip: (req) => process.env.NODE_ENV === 'test' && !req.headers['x-test-ratelimit'],
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      message: 'Too many verification attempts. Please try again after 15 minutes.',
      code: 'RATE_LIMITED',
    },
  },
});

/**
 * General API rate limiter — lighter, for non-auth routes.
 * Max 100 requests per minute per IP.
 */
export const apiLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      message: 'Too many requests. Please slow down.',
      code: 'RATE_LIMITED',
    },
  },
});
