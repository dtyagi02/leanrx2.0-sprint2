import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/authMiddleware.js';
import { ROLES } from '../identity/identity.constants.js';
import { getMyAnalytics } from './analytics.controller.js';

const router = Router();

router.get('/me', requireAuth, requireRole(ROLES.STUDENT), getMyAnalytics);

export const analyticsRouter = router;
