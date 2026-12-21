import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/authMiddleware.js';
import { createSocialWriteLimiter } from '../../middleware/socialRateLimitMiddleware.js';
import {
  validateBody,
  validateObjectIdParam,
  validateQuery,
} from '../../middleware/validateMiddleware.js';
import { ROLES } from '../identity/identity.constants.js';
import {
  getMyProfile,
  getStudentProfile,
  patchMyProfile,
  searchProfiles,
} from './socialProfile.controller.js';
import { profileSearchQuerySchema, updateProfileSchema } from './socialProfile.validation.js';

export function createSocialProfileRouter({ socialWriteRateLimitMax } = {}) {
  const router = Router();
  const socialWriteLimiter = createSocialWriteLimiter({ socialWriteRateLimitMax });

  router.use(requireAuth, requireRole(ROLES.STUDENT));

  // Register static routes before /:studentId so 'me' and 'search' never hit ObjectId validation.
  router.get('/me', getMyProfile);
  router.patch('/me', socialWriteLimiter, validateBody(updateProfileSchema), patchMyProfile);
  router.get('/search', validateQuery(profileSearchQuerySchema), searchProfiles);
  router.get('/:studentId', validateObjectIdParam('studentId'), getStudentProfile);

  return router;
}
