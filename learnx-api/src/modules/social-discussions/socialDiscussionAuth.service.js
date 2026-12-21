import { conflict, forbidden, notFound } from '../../utils/ApiError.js';
import { subjectRepository } from '../subjects/subject.repository.js';
import { socialDiscussionRepository } from './socialDiscussion.repository.js';

/**
 * Shared authorization guard for all subject-scoped social operations.
 * Enforces eligible enrollment status IN ('ENROLLED', 'IN_PROGRESS', 'COMPLETED')
 * using canonical PostgreSQL UUIDs and optionally enforces non-archived writes.
 */
export async function assertSubjectDiscussionAccess({
  studentPgId,
  subjectPgId,
  subject = null,
  requireWritable = false,
  executor,
}) {
  const resolvedSubject = subject ?? (await subjectRepository.findById(subjectPgId, { executor }));
  if (!resolvedSubject) {
    throw notFound('Subject not found');
  }

  const enrollment = await socialDiscussionRepository.findEligibleEnrollment(
    studentPgId,
    resolvedSubject.id,
    { executor }
  );

  if (!enrollment) {
    throw forbidden('Active enrollment in this subject is required');
  }

  if (requireWritable && resolvedSubject.isArchived) {
    throw conflict('This subject is archived and discussions are read-only');
  }

  return {
    subject: resolvedSubject,
    enrollment,
  };
}
