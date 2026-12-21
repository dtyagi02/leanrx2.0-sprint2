/**
 * Standardized API error matching the existing ApiError contract:
 * { timestamp, status, message, fieldErrors }
 */
export class ApiError extends Error {
  constructor(status, message, fieldErrors = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.fieldErrors = fieldErrors;
    this.timestamp = new Date().toISOString();
  }

  toJSON() {
    return {
      timestamp: this.timestamp,
      status: this.status,
      message: this.message,
      fieldErrors: this.fieldErrors,
    };
  }
}

export function badRequest(message, fieldErrors = null) {
  return new ApiError(400, message, fieldErrors);
}

export function unauthorized(message = 'Authentication required') {
  return new ApiError(401, message);
}

export function forbidden(message = 'Access denied') {
  return new ApiError(403, message);
}

export function notFound(message = 'Resource not found') {
  return new ApiError(404, message);
}

export function conflict(message = 'The request conflicts with existing data') {
  return new ApiError(409, message);
}
