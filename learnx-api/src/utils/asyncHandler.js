/**
 * Wraps an async Express route handler and forwards rejected promises to next(err).
 */
export function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}
