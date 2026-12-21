import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';

/**
 * Shared rate limiter for student social write operations (profile edits, follows,
 * future posts/comments/likes/reports).
 */
export function createSocialWriteLimiter({ socialWriteRateLimitMax } = {}) {
  const limitMax = socialWriteRateLimitMax ?? (env.NODE_ENV === 'test' ? 1000 : 60);

  return rateLimit({
    windowMs: 15 * 60 * 1000,
    max: limitMax,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      status: 429,
      message: 'Too many social write requests, please try again later.',
      fieldErrors: null,
    },
  });
}
