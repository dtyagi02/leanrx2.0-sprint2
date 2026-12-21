import { Router } from 'express';
import {
  requireAuth,
  requireModerationCapability,
  requireRole,
} from '../../middleware/authMiddleware.js';
import { createSocialWriteLimiter } from '../../middleware/socialRateLimitMiddleware.js';
import {
  validateBody,
  validateQuery,
  validateUuidParam,
} from '../../middleware/validateMiddleware.js';
import { ROLES } from '../identity/identity.constants.js';
import {
  createStudentReport,
  getModerationReportById,
  getModerationReports,
  listModerationAuditLogs,
  patchModeratedComment,
  patchModeratedPost,
  patchModerationReport,
} from './socialModeration.controller.js';
import {
  createReportSchema,
  listAuditLogsQuerySchema,
  listModerationReportsQuerySchema,
  moderateContentSchema,
  reviewReportSchema,
} from './socialModeration.validation.js';

export function createSocialReportRouter({ socialWriteRateLimitMax } = {}) {
  const router = Router();
  const socialWriteLimiter = createSocialWriteLimiter({ socialWriteRateLimitMax });

  router.use(requireAuth, requireRole(ROLES.STUDENT));
  router.post('/', socialWriteLimiter, validateBody(createReportSchema), createStudentReport);

  return router;
}

export function createAdminModerationRouter({ moderationWriteRateLimitMax } = {}) {
  const router = Router();
  const moderationWriteLimiter = createSocialWriteLimiter({
    socialWriteRateLimitMax: moderationWriteRateLimitMax,
  });

  router.use(requireAuth, requireModerationCapability());

  router.get('/reports', validateQuery(listModerationReportsQuerySchema), getModerationReports);
  router.get('/reports/:reportId', validateUuidParam('reportId'), getModerationReportById);
  router.patch(
    '/reports/:reportId',
    moderationWriteLimiter,
    validateUuidParam('reportId'),
    validateBody(reviewReportSchema),
    patchModerationReport
  );
  router.patch(
    '/posts/:postId',
    moderationWriteLimiter,
    validateUuidParam('postId'),
    validateBody(moderateContentSchema),
    patchModeratedPost
  );
  router.patch(
    '/comments/:commentId',
    moderationWriteLimiter,
    validateUuidParam('commentId'),
    validateBody(moderateContentSchema),
    patchModeratedComment
  );
  router.get('/audit-logs', validateQuery(listAuditLogsQuerySchema), listModerationAuditLogs);

  return router;
}
