import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/authMiddleware.js';
import { validateBody, validateObjectIdParam } from '../../middleware/validateMiddleware.js';
import { ROLES } from '../identity/identity.constants.js';
import {
  checkEnrollment,
  create,
  getMyEnrollmentById,
  getMyEnrollments,
  getSubjectEnrollmentsAdmin,
} from './enrollment.controller.js';
import { createEnrollmentSchema } from './enrollment.schema.js';

const router = Router();

// Student-owned enrollment endpoints (strictly STUDENT role)
router.post('/', requireAuth, requireRole(ROLES.STUDENT), validateBody(createEnrollmentSchema), create);
router.get('/me', requireAuth, requireRole(ROLES.STUDENT), getMyEnrollments);
router.get(
  '/check/:subjectId',
  requireAuth,
  requireRole(ROLES.STUDENT),
  validateObjectIdParam('subjectId'),
  checkEnrollment
);
router.get(
  '/:id',
  requireAuth,
  requireRole(ROLES.STUDENT),
  validateObjectIdParam('id'),
  getMyEnrollmentById
);

export const enrollmentRouter = router;

// Admin enrollment oversight router (mounted under /api/admin)
const adminRouter = Router();
adminRouter.get(
  '/subjects/:subjectId/enrollments',
  requireAuth,
  requireRole(ROLES.ADMIN),
  validateObjectIdParam('subjectId'),
  getSubjectEnrollmentsAdmin
);

export const adminEnrollmentRouter = adminRouter;
