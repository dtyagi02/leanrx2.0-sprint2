import { ApiError, notFound } from '../utils/ApiError.js';

export function notFoundHandler(req, _res, next) {
  next(notFound(`Route ${req.method} ${req.originalUrl} not found`));
}

/**
 * Global Express error handler producing consistent ApiError JSON responses.
 */
export function errorHandler(err, _req, res, _next) {
  if (err instanceof ApiError) {
    return res.status(err.status).json(err.toJSON());
  }

  if (err?.code === 11000) {
    const conflictError = new ApiError(409, 'The request conflicts with existing data');
    return res.status(409).json(conflictError.toJSON());
  }

  if (err?.name === 'CastError') {
    const castError = new ApiError(400, `Invalid ${err.path || 'identifier'}`);
    return res.status(400).json(castError.toJSON());
  }

  if (err?.type === 'entity.parse.failed') {
    const parseError = new ApiError(400, 'Malformed JSON request body');
    return res.status(400).json(parseError.toJSON());
  }

  const status = err?.statusCode || err?.status || 500;
  const message = status >= 500 ? 'Internal server error' : err?.message || 'Request failed';
  const payload = new ApiError(status, message).toJSON();

  return res.status(status).json(payload);
}
