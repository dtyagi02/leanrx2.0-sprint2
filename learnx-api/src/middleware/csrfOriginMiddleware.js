import { env } from '../config/env.js';
import { forbidden } from '../utils/ApiError.js';

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Protects cookie-authenticated state-changing requests against cross-site request
 * forgery by verifying that any browser-supplied Origin/Referer matches allowedOrigins.
 * Requests without Origin/Referer (e.g., same-origin non-browser clients or Supertest)
 * are permitted; browser cross-origin requests always include Origin.
 */
export function verifyAllowedOrigin(allowedOrigins = env.allowedOrigins) {
  const allowedSet = new Set(allowedOrigins);

  return (req, _res, next) => {
    if (!STATE_CHANGING_METHODS.has(req.method)) return next();

    const hasCookie = Boolean(req.cookies?.[env.COOKIE_NAME]);
    if (!hasCookie) return next();

    const origin = req.get('origin');
    if (origin) {
      if (!allowedSet.has(origin)) {
        return next(forbidden('Cross-origin request blocked'));
      }
      return next();
    }

    const referer = req.get('referer');
    if (referer) {
      try {
        const refererOrigin = new URL(referer).origin;
        if (!allowedSet.has(refererOrigin)) {
          return next(forbidden('Cross-origin request blocked'));
        }
      } catch {
        return next(forbidden('Invalid request referer'));
      }
    }

    return next();
  };
}
