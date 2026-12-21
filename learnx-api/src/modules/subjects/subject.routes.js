import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/authMiddleware.js';
import {
  validateBody,
  validateObjectIdParam,
  validateQuery,
} from '../../middleware/validateMiddleware.js';
import { ROLES } from '../identity/identity.constants.js';
import { create, getAll, getById, remove, update } from './subject.controller.js';
import { subjectPayloadSchema, subjectQuerySchema } from './subject.schema.js';

const router = Router();

// Public catalog browsing (returns only Subject metadata; never exposes Topics/Questions/Resources)
router.get('/', validateQuery(subjectQuerySchema), getAll);
router.get('/:id', validateObjectIdParam('id'), getById);

// Admin-only curriculum authoring
router.post('/', requireAuth, requireRole(ROLES.ADMIN), validateBody(subjectPayloadSchema), create);
router.put(
  '/:id',
  requireAuth,
  requireRole(ROLES.ADMIN),
  validateObjectIdParam('id'),
  validateBody(subjectPayloadSchema),
  update
);
router.delete('/:id', requireAuth, requireRole(ROLES.ADMIN), validateObjectIdParam('id'), remove);

export const subjectRouter = router;
