import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  checkStudentEnrollment,
  enrollStudent,
  getStudentEnrollmentById,
  listStudentEnrollments,
  listSubjectEnrollmentsForAdmin,
} from './enrollment.service.js';

export const create = asyncHandler(async (req, res) => {
  const enrollment = await enrollStudent(req.user.id, req.body.subjectId);
  res.status(201).json(enrollment);
});

export const getMyEnrollments = asyncHandler(async (req, res) => {
  const enrollments = await listStudentEnrollments(req.user.id);
  res.status(200).json(enrollments);
});

export const getMyEnrollmentById = asyncHandler(async (req, res) => {
  const enrollment = await getStudentEnrollmentById(req.user.id, req.params.id);
  res.status(200).json(enrollment);
});

export const checkEnrollment = asyncHandler(async (req, res) => {
  const result = await checkStudentEnrollment(req.user.id, req.params.subjectId);
  res.status(200).json(result);
});

export const getSubjectEnrollmentsAdmin = asyncHandler(async (req, res) => {
  const enrollments = await listSubjectEnrollmentsForAdmin(req.params.subjectId);
  res.status(200).json(enrollments);
});
