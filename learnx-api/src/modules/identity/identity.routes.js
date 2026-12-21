import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { env } from '../../config/env.js';
import { requireAuth } from '../../middleware/authMiddleware.js';
import { validateBody } from '../../middleware/validateMiddleware.js';
import { login, logout, me, register } from './identity.controller.js';
import { loginSchema, registerSchema } from './identity.validation.js';

export function createIdentityRouter({ authRateLimitMax } = {}) {
  const router = Router();
  const limitMax = authRateLimitMax ?? (env.NODE_ENV === 'test' ? 1000 : 30);

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: limitMax,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      status: 429,
      message: 'Too many authentication attempts, please try again later.',
      fieldErrors: null,
    },
  });

  router.post('/register', authLimiter, validateBody(registerSchema), register);
  router.post('/login', authLimiter, validateBody(loginSchema), login);
  router.get('/me', requireAuth, me);
  router.post('/logout', logout);

  return router;
}
