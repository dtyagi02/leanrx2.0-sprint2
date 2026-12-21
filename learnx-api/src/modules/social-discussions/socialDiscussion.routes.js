import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/authMiddleware.js';
import { createSocialWriteLimiter } from '../../middleware/socialRateLimitMiddleware.js';
import {
  validateBody,
  validateQuery,
  validateUuidParam,
} from '../../middleware/validateMiddleware.js';
import { ROLES } from '../identity/identity.constants.js';
import {
  createPost,
  deletePost,
  getPostById,
  getPosts,
  patchPost,
} from './socialDiscussion.controller.js';
import {
  createPostSchema,
  listPostsQuerySchema,
  updatePostSchema,
} from './socialDiscussion.validation.js';

export function createSocialPostRouter({ socialWriteRateLimitMax } = {}) {
  const router = Router();
  const socialWriteLimiter = createSocialWriteLimiter({ socialWriteRateLimitMax });

  router.use(requireAuth, requireRole(ROLES.STUDENT));

  router.post('/', socialWriteLimiter, validateBody(createPostSchema), createPost);
  router.get('/', validateQuery(listPostsQuerySchema), getPosts);
  router.get('/:postId', validateUuidParam('postId'), getPostById);
  router.patch(
    '/:postId',
    socialWriteLimiter,
    validateUuidParam('postId'),
    validateBody(updatePostSchema),
    patchPost
  );
  router.delete('/:postId', socialWriteLimiter, validateUuidParam('postId'), deletePost);

  return router;
}
