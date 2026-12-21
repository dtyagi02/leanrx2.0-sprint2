import { badRequest, conflict, notFound } from '../../utils/ApiError.js';
import { allocateTransitionalMongoId } from '../../utils/pgRepositoryUtils.js';
import { withPgTransaction } from '../../utils/postgresTransaction.js';
import { ENROLLMENT_STATUSES } from '../enrollments/enrollment.constants.js';
import { enrollmentRepository } from '../enrollments/enrollment.repository.js';
import { progressRepository } from '../progress/progress.repository.js';
import { subjectRepository } from '../subjects/subject.repository.js';
import { toTopicResponse } from './topic.mapper.js';
import { topicRepository } from './topic.repository.js';

async function findSubjectOrThrow(subjectExternalId, executor = null) {
  const subject = await subjectRepository.findByLegacyMongoId(subjectExternalId, { executor });
  if (!subject) {
    throw notFound(`Subject ${subjectExternalId} not found`);
  }
  return subject;
}

async function ensureUniqueTopicName(subjectPgId, name, excludeTopicPgId = null, executor = null) {
  const duplicate = await topicRepository.findByNameInSubjectCaseInsensitive(subjectPgId, name, {
    excludeId: excludeTopicPgId,
    executor,
  });
  if (duplicate) {
    throw conflict('A topic with this name already exists in this subject');
  }
}

export async function listTopics({ subjectId, enrolledSubjectIds } = {}) {
  if (subjectId) {
    const subject = await subjectRepository.findByLegacyMongoId(subjectId);
    if (!subject) return [];
    const items = await topicRepository.list({ subjectId: subject.id });
    return items.map(toTopicResponse);
  }

  if (Array.isArray(enrolledSubjectIds)) {
    if (enrolledSubjectIds.length === 0) return [];
    const subjects = await subjectRepository.findManyByLegacyMongoIds(enrolledSubjectIds);
    const items = await topicRepository.list({ subjectIds: subjects.map((s) => s.id) });
    return items.map(toTopicResponse);
  }

  const items = await topicRepository.list();
  return items.map(toTopicResponse);
}

export async function getTopicById(id) {
  const topic = await topicRepository.findByLegacyMongoId(id);
  if (!topic) {
    throw notFound(`Topic ${id} not found`);
  }
  return toTopicResponse(topic);
}

export async function createTopic(payload) {
  const subject = await findSubjectOrThrow(payload.subjectId);
  await ensureUniqueTopicName(subject.id, payload.name);

  const created = await withPgTransaction(async (client) => {
    await ensureUniqueTopicName(subject.id, payload.name, null, client);
    return topicRepository.createTopic(
      {
        ...payload,
        subjectId: subject.id,
        legacyMongoId: allocateTransitionalMongoId(),
      },
      { executor: client }
    );
  });

  return toTopicResponse(created);
}

export async function updateTopic(id, payload) {
  const existing = await topicRepository.findByLegacyMongoId(id);
  if (!existing) {
    throw notFound(`Topic ${id} not found`);
  }

  const subject = await findSubjectOrThrow(payload.subjectId);
  if (existing.subjectId !== subject.id) {
    throw badRequest('Topic does not belong to the specified subject');
  }

  const updated = await withPgTransaction(async (client) => {
    await ensureUniqueTopicName(subject.id, payload.name, existing.id, client);
    return topicRepository.updateById(existing.id, payload, { executor: client });
  });

  return toTopicResponse(updated);
}

/**
 * Atomically deletes a Topic and its PostgreSQL children (topic_prerequisites,
 * Questions, Resources, LessonProgress, LessonResourceCompletions via ON DELETE
 * CASCADE) inside a PostgreSQL transaction, detaches historical QuizAttempt FKs
 * via ON DELETE SET NULL (preserving immutable snapshots & original_topic_id),
 * and recalculates PostgreSQL Enrollment statuses inside the same transaction.
 */
export async function deleteTopicCascade(id) {
  const existing = await topicRepository.findByLegacyMongoId(id);
  if (!existing) {
    throw notFound(`Topic ${id} not found`);
  }

  await withPgTransaction(async (client) => {
    const deleted = await topicRepository.deleteById(existing.id, { executor: client });
    if (!deleted) {
      throw notFound(`Topic ${id} not found`);
    }

    const [remainingTopics, enrollments] = await Promise.all([
      topicRepository.list({ subjectId: existing.subjectId }, { executor: client }),
      enrollmentRepository.findBySubjectId(existing.subjectId, { executor: client }),
    ]);

    const totalTopicsCount = remainingTopics.length;
    const activeTopicPgIds = new Set(remainingTopics.map((t) => t.id));

    for (const enrollment of enrollments) {
      const lockedEnrollment = await enrollmentRepository.lockByIdForUpdate(enrollment.id, {
        executor: client,
      });
      const progressRows = await progressRepository.findByStudentAndSubject(
        enrollment.studentId,
        existing.subjectId,
        { executor: client }
      );
      const activeProgress = progressRows.filter((row) => activeTopicPgIds.has(row.topicId));
      const completedTopicsCount = activeProgress.filter((d) => d.completed).length;
      const hasAnyActivity = activeProgress.some(
        (d) =>
          d.completed ||
          (Array.isArray(d.completedResourcePgIds) && d.completedResourcePgIds.length > 0) ||
          d.lastQuizAt != null
      );

      let nextStatus = ENROLLMENT_STATUSES.ENROLLED;
      let nextCompletedAt = null;
      if (totalTopicsCount > 0 && completedTopicsCount === totalTopicsCount) {
        nextStatus = ENROLLMENT_STATUSES.COMPLETED;
        nextCompletedAt = lockedEnrollment?.completedAt ?? enrollment.completedAt ?? new Date();
      } else if (hasAnyActivity) {
        nextStatus = ENROLLMENT_STATUSES.IN_PROGRESS;
      }

      await enrollmentRepository.updateStatusById(
        enrollment.id,
        { status: nextStatus, completedAt: nextCompletedAt },
        { executor: client }
      );
    }
  });
}
