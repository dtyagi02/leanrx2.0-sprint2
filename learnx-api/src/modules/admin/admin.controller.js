import { asyncHandler } from '../../utils/asyncHandler.js';
import { queryQuizAttempts } from '../quizzes/quizAttempt.service.js';
import {
  getAdminQuizAttemptById,
  getAdminReports,
  getAdminStudentMetrics,
  getStudentDetailForAdmin,
  getStudentEnrollmentsForAdmin,
  getStudentProgressForAdmin,
  getStudentQuizAttemptByIdForAdmin,
  getStudentQuizAttemptsForAdmin,
  listStudentsForAdmin,
  setStudentBlockedStatus,
} from './admin.service.js';

export const getStudents = asyncHandler(async (_req, res) => {
  const students = await listStudentsForAdmin();
  res.status(200).json(students);
});

export const getMetrics = asyncHandler(async (_req, res) => {
  const metrics = await getAdminStudentMetrics();
  res.status(200).json(metrics);
});

export const getStudent = asyncHandler(async (req, res) => {
  const detail = await getStudentDetailForAdmin(req.params.id);
  res.status(200).json(detail);
});

export const getStudentEnrollments = asyncHandler(async (req, res) => {
  const enrollments = await getStudentEnrollmentsForAdmin(req.params.id);
  res.status(200).json(enrollments);
});

export const getStudentProgress = asyncHandler(async (req, res) => {
  const progress = await getStudentProgressForAdmin(req.params.id);
  res.status(200).json(progress);
});

export const getStudentQuizAttempts = asyncHandler(async (req, res) => {
  const result = await getStudentQuizAttemptsForAdmin(req.params.id, req.validatedQuery || {});
  if (!result.paginated) {
    return res.status(200).json(result.items);
  }
  return res.status(200).json({
    items: result.items,
    pagination: result.pagination,
  });
});

export const getStudentQuizAttempt = asyncHandler(async (req, res) => {
  const attempt = await getStudentQuizAttemptByIdForAdmin(req.params.id, req.params.attemptId);
  res.status(200).json(attempt);
});

export const blockStudent = asyncHandler(async (req, res) => {
  const updated = await setStudentBlockedStatus(req.params.id, true);
  res.status(200).json(updated);
});

export const unblockStudent = asyncHandler(async (req, res) => {
  const updated = await setStudentBlockedStatus(req.params.id, false);
  res.status(200).json(updated);
});

export const listQuizAttempts = asyncHandler(async (req, res) => {
  const result = await queryQuizAttempts(req.validatedQuery || {});
  if (!result.paginated) {
    res.set('X-Total-Count', String(result.items.length));
    return res.status(200).json(result.items);
  }
  res.set('X-Total-Count', String(result.pagination.totalItems));
  return res.status(200).json({
    items: result.items,
    pagination: result.pagination,
  });
});

export const getQuizAttempt = asyncHandler(async (req, res) => {
  const attempt = await getAdminQuizAttemptById(req.params.attemptId);
  res.status(200).json(attempt);
});

export const getReports = asyncHandler(async (_req, res) => {
  const reports = await getAdminReports();
  res.status(200).json(reports);
});

