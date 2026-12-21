import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/authMiddleware.js';
import {
  validateBody,
  validateObjectIdParam,
  validateQuery,
} from '../../middleware/validateMiddleware.js';
import { ROLES } from '../identity/identity.constants.js';
import { createAttempt, getMyAttemptById, getMyAttempts } from './quizAttempt.controller.js';
import { quizAttemptQuerySchema, submitQuizAttemptSchema } from './quizAttempt.schema.js';

const router = Router();

// All student quiz attempt routes require STUDENT role; submission also checks active enrollment in service transaction
router.get('/', requireAuth, requireRole(ROLES.STUDENT), validateQuery(quizAttemptQuerySchema), getMyAttempts);
router.get(
  '/:attemptId',
  requireAuth,
  requireRole(ROLES.STUDENT),
  validateObjectIdParam('attemptId'),
  getMyAttemptById
);
router.post('/', requireAuth, requireRole(ROLES.STUDENT), validateBody(submitQuizAttemptSchema), createAttempt);

export const quizAttemptRouter = router;

