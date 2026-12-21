import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/authMiddleware.js';
import { validateObjectIdParam } from '../../middleware/validateMiddleware.js';
import { ROLES } from '../identity/identity.constants.js';
import {
  getMyEnrollmentProgress,
  getMyProgress,
  getMySubjectProgress,
  markResourceComplete,
  markTopicComplete,
} from './progress.controller.js';

const router = Router();

// All learning progress routes are strictly scoped to the authenticated STUDENT
router.get('/', requireAuth, requireRole(ROLES.STUDENT), getMyProgress);
router.get(
  '/enrollments/:enrollmentId',
  requireAuth,
  requireRole(ROLES.STUDENT),
  validateObjectIdParam('enrollmentId'),
  getMyEnrollmentProgress
);
router.get(
  '/subjects/:subjectId',
  requireAuth,
  requireRole(ROLES.STUDENT),
  validateObjectIdParam('subjectId'),
  getMySubjectProgress
);
router.post(
  '/resources/:resourceId/complete',
  requireAuth,
  requireRole(ROLES.STUDENT),
  validateObjectIdParam('resourceId'),
  markResourceComplete
);
router.post(
  '/topics/:topicId/complete',
  requireAuth,
  requireRole(ROLES.STUDENT),
  validateObjectIdParam('topicId'),
  markTopicComplete
);

export const progressRouter = router;
