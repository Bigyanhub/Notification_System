import jwt from 'jsonwebtoken';
import env from '../config/env.js';

/**
 * JWT authentication middleware.
 * Verifies the Bearer token from the Authorization header and attaches
 * the decoded payload ({ id, role }) to req.user.
 */
export function authenticate(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      success: false,
      error: {
        message: 'Authentication required. Provide a valid Bearer token.',
        code: 'UNAUTHORIZED',
      },
    });
  }

  const token = authHeader.split(' ')[1];

  try {
    const decoded = jwt.verify(token, env.JWT_SECRET);
    req.user = decoded; // { id, role, iat, exp }
    next();
  } catch (err) {
    const message =
      err.name === 'TokenExpiredError'
        ? 'Token has expired. Please log in again.'
        : 'Invalid or malformed token.';

    return res.status(401).json({
      success: false,
      error: {
        message,
        code: 'UNAUTHORIZED',
      },
    });
  }
}

/**
 * Role-based access control middleware factory.
 * Must be used AFTER authenticate.
 *
 * @param {...string} allowedRoles - Roles permitted to access the route
 * @returns {import('express').RequestHandler}
 *
 * Usage:
 *   router.use(authenticate, requireRole('superadmin'));
 */
export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        error: {
          message: 'Forbidden. You do not have permission to access this resource.',
          code: 'FORBIDDEN',
        },
      });
    }
    next();
  };
}
