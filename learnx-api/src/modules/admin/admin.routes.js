import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/authMiddleware.js';
import { validateBody, validateObjectIdParam, validateQuery } from '../../middleware/validateMiddleware.js';
import { ROLES } from '../identity/identity.constants.js';
import { getAllAdmin, setArchive } from '../subjects/subject.controller.js';
import { archiveSubjectSchema, subjectQuerySchema } from '../subjects/subject.schema.js';
import {
  adminQuizAttemptQuerySchema,
  quizAttemptQuerySchema,
} from '../quizzes/quizAttempt.schema.js';
import {
  blockStudent,
  getMetrics,
  getQuizAttempt,
  getReports,
  getStudent,
  getStudentEnrollments,
  getStudentProgress,
  getStudentQuizAttempt,
  getStudentQuizAttempts,
  getStudents,
  listQuizAttempts,
  unblockStudent,
} from './admin.controller.js';

const router = Router();

// Every admin route requires authenticated ADMIN role
router.use(requireAuth, requireRole(ROLES.ADMIN));

// Student oversight (register /students/metrics BEFORE /students/:id)
router.get('/students', getStudents);
router.get('/students/metrics', getMetrics);
router.get('/students/:id', validateObjectIdParam('id'), getStudent);
router.get('/students/:id/enrollments', validateObjectIdParam('id'), getStudentEnrollments);
router.get('/students/:id/progress', validateObjectIdParam('id'), getStudentProgress);
router.get(
  '/students/:id/quiz-attempts',
  validateObjectIdParam('id'),
  validateQuery(quizAttemptQuerySchema),
  getStudentQuizAttempts
);
router.get(
  '/students/:id/quiz-attempts/:attemptId',
  validateObjectIdParam('id'),
  validateObjectIdParam('attemptId'),
  getStudentQuizAttempt
);
router.patch('/students/:id/block', validateObjectIdParam('id'), blockStudent);
router.patch('/students/:id/unblock', validateObjectIdParam('id'), unblockStudent);

// Quiz attempt oversight
router.get('/quiz-attempts', validateQuery(adminQuizAttemptQuerySchema), listQuizAttempts);
router.get('/quiz-attempts/:attemptId', validateObjectIdParam('attemptId'), getQuizAttempt);

// Platform reports
router.get('/reports', getReports);

// Subject archival & full admin subject list
router.get('/subjects', validateQuery(subjectQuerySchema), getAllAdmin);
router.patch(
  '/subjects/:subjectId/archive',
  validateObjectIdParam('subjectId'),
  validateBody(archiveSubjectSchema),
  setArchive
);

export const adminRouter = router;

