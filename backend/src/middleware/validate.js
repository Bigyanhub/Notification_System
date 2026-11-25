import { z } from 'zod';

/**
 * Generic Zod validation middleware factory.
 * Validates req.body, req.query, and/or req.params against provided schemas.
 *
 * @param {{ body?: z.ZodType, query?: z.ZodType, params?: z.ZodType }} schemas
 * @returns {import('express').RequestHandler}
 *
 * Usage:
 *   router.post('/register', validate({ body: registerSchema }), controller);
 */
export function validate(schemas) {
  return (req, res, next) => {
    const errors = [];

    if (schemas.body) {
      const result = schemas.body.safeParse(req.body);
      if (!result.success) {
        errors.push(...formatErrors(result.error, 'body'));
      } else {
        req.body = result.data; // Use parsed/coerced values
      }
    }

    if (schemas.query) {
      const result = schemas.query.safeParse(req.query);
      if (!result.success) {
        errors.push(...formatErrors(result.error, 'query'));
      } else {
        try {
          req.query = result.data;
        } catch {
          Object.defineProperty(req, 'query', {
            value: result.data,
            writable: true,
            enumerable: true,
            configurable: true,
          });
        }
      }
    }

    if (schemas.params) {
      const result = schemas.params.safeParse(req.params);
      if (!result.success) {
        errors.push(...formatErrors(result.error, 'params'));
      } else {
        try {
          req.params = result.data;
        } catch {
          Object.defineProperty(req, 'params', {
            value: result.data,
            writable: true,
            enumerable: true,
            configurable: true,
          });
        }
      }
    }

    if (errors.length > 0) {
      return res.status(400).json({
        success: false,
        error: {
          message: 'Validation failed',
          code: 'VALIDATION_ERROR',
          details: errors,
        },
      });
    }

    next();
  };
}

/**
 * Transform ZodError issues into a clean array of field-level errors.
 * @param {z.ZodError} zodError
 * @param {string} source - 'body', 'query', or 'params'
 */
function formatErrors(zodError, source) {
  return zodError.issues.map((issue) => ({
    source,
    field: issue.path.join('.'),
    message: issue.message,
  }));
}
