import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/authMiddleware.js';
import { requireEnrollmentFor } from '../../middleware/enrollmentMiddleware.js';
import {
  validateBody,
  validateObjectIdParam,
  validateQuery,
} from '../../middleware/validateMiddleware.js';
import { ROLES } from '../identity/identity.constants.js';
import { create, getAll, getById, remove, update } from './topic.controller.js';
import { topicPayloadSchema, topicQuerySchema } from './topic.schema.js';

const router = Router();

// Protected content: ADMINs bypass; STUDENTs require active enrollment
router.get(
  '/',
  requireAuth,
  validateQuery(topicQuerySchema),
  requireEnrollmentFor('subjectQuery'),
  getAll
);
router.get(
  '/:id',
  requireAuth,
  validateObjectIdParam('id'),
  requireEnrollmentFor('topicParam', 'id'),
  getById
);

// Admin-only topic authoring
router.post('/', requireAuth, requireRole(ROLES.ADMIN), validateBody(topicPayloadSchema), create);
router.put(
  '/:id',
  requireAuth,
  requireRole(ROLES.ADMIN),
  validateObjectIdParam('id'),
  validateBody(topicPayloadSchema),
  update
);
router.delete('/:id', requireAuth, requireRole(ROLES.ADMIN), validateObjectIdParam('id'), remove);

export const topicRouter = router;
