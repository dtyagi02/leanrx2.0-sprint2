import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  getStudentQuizAttemptById,
  queryQuizAttempts,
  submitQuizAttempt,
} from './quizAttempt.service.js';

export const getMyAttempts = asyncHandler(async (req, res) => {
  const result = await queryQuizAttempts({
    ...(req.validatedQuery || {}),
    studentId: req.user.id,
  });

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

export const getMyAttemptById = asyncHandler(async (req, res) => {
  const attempt = await getStudentQuizAttemptById(req.user.id, req.params.attemptId);
  res.status(200).json(attempt);
});

export const createAttempt = asyncHandler(async (req, res) => {
  const attempt = await submitQuizAttempt(req.user.id, req.body);
  res.status(201).json(attempt);
});

