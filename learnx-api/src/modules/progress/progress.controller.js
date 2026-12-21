import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  completeResource,
  completeTopic,
  getAllStudentProgress,
  getEnrollmentProgress,
  getSubjectProgress,
} from './progress.service.js';

export const getMyProgress = asyncHandler(async (req, res) => {
  const report = await getAllStudentProgress(req.user.id);
  res.status(200).json(report);
});

export const getMyEnrollmentProgress = asyncHandler(async (req, res) => {
  const report = await getEnrollmentProgress(req.user.id, req.params.enrollmentId);
  res.status(200).json(report);
});

export const getMySubjectProgress = asyncHandler(async (req, res) => {
  const report = await getSubjectProgress(req.user.id, req.params.subjectId);
  res.status(200).json(report);
});

export const markResourceComplete = asyncHandler(async (req, res) => {
  const result = await completeResource(req.user.id, req.params.resourceId);
  res.status(200).json(result);
});

export const markTopicComplete = asyncHandler(async (req, res) => {
  const result = await completeTopic(req.user.id, req.params.topicId);
  res.status(200).json(result);
});
