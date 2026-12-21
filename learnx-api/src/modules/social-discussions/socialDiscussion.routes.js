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
  createComment,
  createPost,
  createReply,
  deleteComment,
  deletePost,
  getPostById,
  getPostComments,
  getPosts,
  likePost,
  patchComment,
  patchPost,
  unlikePost,
} from './socialDiscussion.controller.js';
import {
  createCommentSchema,
  createPostSchema,
  createReplySchema,
  listCommentsQuerySchema,
  listPostsQuerySchema,
  updateCommentSchema,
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
  router.get(
    '/:postId/comments',
    validateUuidParam('postId'),
    validateQuery(listCommentsQuerySchema),
    getPostComments
  );
  router.post(
    '/:postId/comments',
    socialWriteLimiter,
    validateUuidParam('postId'),
    validateBody(createCommentSchema),
    createComment
  );
  router.put('/:postId/like', socialWriteLimiter, validateUuidParam('postId'), likePost);
  router.delete('/:postId/like', socialWriteLimiter, validateUuidParam('postId'), unlikePost);

  return router;
}

export function createSocialCommentRouter({ socialWriteRateLimitMax } = {}) {
  const router = Router();
  const socialWriteLimiter = createSocialWriteLimiter({ socialWriteRateLimitMax });

  router.use(requireAuth, requireRole(ROLES.STUDENT));

  router.post(
    '/:commentId/replies',
    socialWriteLimiter,
    validateUuidParam('commentId'),
    validateBody(createReplySchema),
    createReply
  );
  router.patch(
    '/:commentId',
    socialWriteLimiter,
    validateUuidParam('commentId'),
    validateBody(updateCommentSchema),
    patchComment
  );
  router.delete('/:commentId', socialWriteLimiter, validateUuidParam('commentId'), deleteComment);

  return router;
}
