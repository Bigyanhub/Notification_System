/**
 * Standard response helpers for consistent API output.
 */

/**
 * Send a success response.
 * @param {import('express').Response} res
 * @param {*} data - Payload to include in the response
 * @param {number} [statusCode=200]
 */
export function success(res, data, statusCode = 200) {
  res.status(statusCode).json({
    success: true,
    data,
  });
}

/**
 * Send an error response.
 * @param {import('express').Response} res
 * @param {string} message
 * @param {number} [statusCode=400]
 * @param {string} [code='BAD_REQUEST']
 */
export function error(res, message, statusCode = 400, code = 'BAD_REQUEST') {
  res.status(statusCode).json({
    success: false,
    error: {
      message,
      code,
    },
  });
}

/**
 * Create an error object with statusCode and code for the error handler.
 * @param {string} message
 * @param {number} statusCode
 * @param {string} [code]
 * @returns {Error & { statusCode: number, code: string }}
 */
export function createError(message, statusCode = 400, code = 'BAD_REQUEST') {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}
