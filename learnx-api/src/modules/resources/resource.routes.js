import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/authMiddleware.js';
import { requireEnrollmentFor } from '../../middleware/enrollmentMiddleware.js';
import {
  validateBody,
  validateObjectIdParam,
  validateQuery,
} from '../../middleware/validateMiddleware.js';
import { ROLES } from '../identity/identity.constants.js';
import { create, getAll, getById, remove, update } from './resource.controller.js';
import { resourcePayloadSchema, resourceQuerySchema } from './resource.schema.js';

const router = Router();

// Protected learning content: ADMINs bypass; STUDENTs require active enrollment
router.get(
  '/',
  requireAuth,
  validateQuery(resourceQuerySchema),
  requireEnrollmentFor('topicQuery'),
  getAll
);
router.get(
  '/:id',
  requireAuth,
  validateObjectIdParam('id'),
  requireEnrollmentFor('resourceParam', 'id'),
  getById
);

// Admin-only resource authoring
router.post('/', requireAuth, requireRole(ROLES.ADMIN), validateBody(resourcePayloadSchema), create);
router.put(
  '/:id',
  requireAuth,
  requireRole(ROLES.ADMIN),
  validateObjectIdParam('id'),
  validateBody(resourcePayloadSchema),
  update
);
router.delete('/:id', requireAuth, requireRole(ROLES.ADMIN), validateObjectIdParam('id'), remove);

export const resourceRouter = router;
