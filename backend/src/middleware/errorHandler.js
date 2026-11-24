/**
 * Centralized error handling middleware.
 * Normalizes all errors into a consistent JSON format:
 *   { success: false, error: { message, code } }
 */

/**
 * @param {Error} err
 * @param {import('express').Request} _req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} _next
 */
export function errorHandler(err, _req, res, _next) {
  // Log full stack in development, single-line in production
  if (process.env.NODE_ENV !== 'production') {
    console.error('❌ Error:', err.stack || err.message);
  } else {
    console.error('❌ Error:', err.message);
  }

  const statusCode = err.statusCode || err.status || 500;
  const code = err.code || 'INTERNAL_ERROR';

  res.status(statusCode).json({
    success: false,
    error: {
      message: statusCode === 500 ? 'Internal Server Error' : err.message,
      code,
    },
  });
}

/**
 * Handle 404 — no route matched.
 */
export function notFoundHandler(_req, res) {
  res.status(404).json({
    success: false,
    error: {
      message: 'Route not found',
      code: 'NOT_FOUND',
    },
  });
}
