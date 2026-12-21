import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/authMiddleware.js';
import { createSocialWriteLimiter } from '../../middleware/socialRateLimitMiddleware.js';
import { validateObjectIdParam, validateQuery } from '../../middleware/validateMiddleware.js';
import { ROLES } from '../identity/identity.constants.js';
import {
  followStudent,
  getFollowers,
  getFollowing,
  unfollowStudent,
} from './socialFollow.controller.js';
import { followListQuerySchema } from './socialFollow.validation.js';

export function createSocialFollowRouter({ socialWriteRateLimitMax } = {}) {
  const router = Router();
  const socialWriteLimiter = createSocialWriteLimiter({ socialWriteRateLimitMax });

  router.use(requireAuth, requireRole(ROLES.STUDENT));

  router.post('/:studentId', socialWriteLimiter, validateObjectIdParam('studentId'), followStudent);
  router.delete('/:studentId', socialWriteLimiter, validateObjectIdParam('studentId'), unfollowStudent);
  router.get(
    '/:studentId/followers',
    validateObjectIdParam('studentId'),
    validateQuery(followListQuerySchema),
    getFollowers
  );
  router.get(
    '/:studentId/following',
    validateObjectIdParam('studentId'),
    validateQuery(followListQuerySchema),
    getFollowing
  );

  return router;
}
