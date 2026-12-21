import { toEnrollmentBaseResponse } from '../modules/enrollments/enrollment.mapper.js';
import { enrollmentRepository } from '../modules/enrollments/enrollment.repository.js';
import { ROLES } from '../modules/identity/identity.constants.js';
import { identityRepository } from '../modules/identity/identity.repository.js';
import { questionRepository } from '../modules/questions/question.repository.js';
import { resourceRepository } from '../modules/resources/resource.repository.js';
import { subjectRepository } from '../modules/subjects/subject.repository.js';
import { topicRepository } from '../modules/topics/topic.repository.js';
import { forbidden, notFound, unauthorized } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

/**
 * Verifies that `studentExternalId` has an active PostgreSQL enrollment in
 * `subjectExternalId`. Returns a compatibility wrapper exposing both
 * external 24-hex compatibility IDs (`id`, `studentId`, `subjectId`) and
 * PostgreSQL UUID primary/foreign keys (`pgId`, `pgStudentId`, `pgSubjectId`),
 * or throws 403 Forbidden.
 */
export async function assertStudentEnrolled(studentExternalId, subjectExternalId) {
  const [student, subject] = await Promise.all([
    identityRepository.findByLegacyMongoId(studentExternalId),
    subjectRepository.findByLegacyMongoId(subjectExternalId),
  ]);

  if (!student || !subject) {
    throw forbidden('Active enrollment in this subject is required');
  }

  const enrollment = await enrollmentRepository.findByStudentAndSubject(student.id, subject.id);
  if (!enrollment) {
    throw forbidden('Active enrollment in this subject is required');
  }

  const base = toEnrollmentBaseResponse(enrollment);
  return {
    ...base,
    _id: base.id,
    pgId: enrollment.id,
    pgStudentId: enrollment.studentId,
    pgSubjectId: enrollment.subjectId,
  };
}

export async function getEnrolledSubjectIds(studentExternalId) {
  const student = await identityRepository.findByLegacyMongoId(studentExternalId);
  if (!student) {
    return [];
  }
  const subjects = await enrollmentRepository.getEnrolledSubjectsForStudent(student.id);
  return subjects.map((item) => item.externalId);
}

async function resolveSubjectFromTopic(topicExternalId) {
  const topic = await topicRepository.findByLegacyMongoId(topicExternalId);
  if (!topic) {
    throw notFound(`Topic ${topicExternalId} not found`);
  }
  return topic.subjectLegacyMongoId || topic.subjectId;
}

/**
 * Middleware enforcing enrollment-based content authorization.
 * - ADMIN users bypass enrollment checks.
 * - STUDENT users must hold an active PostgreSQL Enrollment for the resolved Subject.
 * - Unfiltered list requests for STUDENTs attach `req.enrolledSubjectIds` so
 *   services return only content belonging to enrolled subjects.
 */
export function requireEnrollmentFor(mode, paramName = 'id') {
  return asyncHandler(async (req, _res, next) => {
    if (!req.user) {
      throw unauthorized('Authentication required');
    }
    if (req.user.role === ROLES.ADMIN) {
      return next();
    }
    if (req.user.role !== ROLES.STUDENT) {
      throw forbidden('Insufficient permissions');
    }

    if (mode === 'subjectParam') {
      const subjectId = req.params[paramName];
      const subject = await subjectRepository.findByLegacyMongoId(subjectId);
      if (!subject) throw notFound(`Subject ${subjectId} not found`);
      req.enrollment = await assertStudentEnrolled(req.user.id, subjectId);
      return next();
    }

    if (mode === 'topicParam') {
      const topicId = req.params[paramName];
      const subjectId = await resolveSubjectFromTopic(topicId);
      req.enrollment = await assertStudentEnrolled(req.user.id, subjectId);
      return next();
    }

    if (mode === 'questionParam') {
      const questionId = req.params[paramName];
      const question = await questionRepository.findByLegacyMongoId(questionId);
      if (!question) throw notFound(`Question ${questionId} not found`);
      const subjectId = await resolveSubjectFromTopic(
        question.topicLegacyMongoId || question.topicId
      );
      req.enrollment = await assertStudentEnrolled(req.user.id, subjectId);
      return next();
    }

    if (mode === 'resourceParam') {
      const resourceId = req.params[paramName];
      const resource = await resourceRepository.findByLegacyMongoId(resourceId);
      if (!resource) throw notFound(`Resource ${resourceId} not found`);
      const subjectId = await resolveSubjectFromTopic(
        resource.topicLegacyMongoId || resource.topicId
      );
      req.enrollment = await assertStudentEnrolled(req.user.id, subjectId);
      return next();
    }

    if (mode === 'subjectQuery') {
      const subjectId = req.validatedQuery?.subjectId;
      if (subjectId) {
        const subject = await subjectRepository.findByLegacyMongoId(subjectId);
        if (!subject) throw notFound(`Subject ${subjectId} not found`);
        req.enrollment = await assertStudentEnrolled(req.user.id, subjectId);
      } else {
        req.enrolledSubjectIds = await getEnrolledSubjectIds(req.user.id);
      }
      return next();
    }

    if (mode === 'topicQuery') {
      const topicId = req.validatedQuery?.topicId;
      if (topicId) {
        const subjectId = await resolveSubjectFromTopic(topicId);
        req.enrollment = await assertStudentEnrolled(req.user.id, subjectId);
      } else {
        req.enrolledSubjectIds = await getEnrolledSubjectIds(req.user.id);
      }
      return next();
    }

    throw new Error(`Unsupported enrollment authorization mode: ${mode}`);
  });
}
