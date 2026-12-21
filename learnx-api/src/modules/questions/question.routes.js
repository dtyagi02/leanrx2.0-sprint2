import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/authMiddleware.js';
import { requireEnrollmentFor } from '../../middleware/enrollmentMiddleware.js';
import {
  validateBody,
  validateObjectIdParam,
  validateQuery,
} from '../../middleware/validateMiddleware.js';
import { ROLES } from '../identity/identity.constants.js';
import { create, getAll, getById, remove, update } from './question.controller.js';
import { questionPayloadSchema, questionQuerySchema } from './question.schema.js';

const router = Router();

// Protected quiz content: requires auth, active enrollment for STUDENTs, and role-based response projection
router.get(
  '/',
  requireAuth,
  validateQuery(questionQuerySchema),
  requireEnrollmentFor('topicQuery'),
  getAll
);
router.get(
  '/:id',
  requireAuth,
  validateObjectIdParam('id'),
  requireEnrollmentFor('questionParam', 'id'),
  getById
);

// Admin-only question authoring
router.post('/', requireAuth, requireRole(ROLES.ADMIN), validateBody(questionPayloadSchema), create);
router.put(
  '/:id',
  requireAuth,
  requireRole(ROLES.ADMIN),
  validateObjectIdParam('id'),
  validateBody(questionPayloadSchema),
  update
);
router.delete('/:id', requireAuth, requireRole(ROLES.ADMIN), validateObjectIdParam('id'), remove);

export const questionRouter = router;
