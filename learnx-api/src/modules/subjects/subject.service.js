import { conflict, notFound } from '../../utils/ApiError.js';
import { allocateTransitionalMongoId } from '../../utils/pgRepositoryUtils.js';
import { withPgTransaction } from '../../utils/postgresTransaction.js';
import { toSubjectResponse } from './subject.mapper.js';
import { subjectRepository } from './subject.repository.js';

async function ensureUniqueSubjectName(name, excludePgId = null, executor = null) {
  const duplicate = await subjectRepository.findByNameCaseInsensitive(name, {
    excludeId: excludePgId,
    executor,
  });
  if (duplicate) {
    throw conflict('A subject with this name already exists');
  }
}

export async function listSubjects({ q, search, difficulty, page, limit, includeArchived = false } = {}) {
  const searchTerm = q || search;
  const result = await subjectRepository.list({
    searchTerm,
    difficulty,
    page,
    limit,
    includeArchived,
  });
  const items = result.items.map(toSubjectResponse);

  if (!result.paginated) {
    return { paginated: false, items };
  }

  const totalPages = Math.ceil(result.totalItems / result.limit);
  return {
    paginated: true,
    items,
    pagination: {
      page: result.page,
      limit: result.limit,
      totalItems: result.totalItems,
      totalPages,
      hasNextPage: result.page < totalPages,
      hasPrevPage: result.page > 1,
    },
  };
}

export async function getSubjectById(id) {
  const subject = await subjectRepository.findByLegacyMongoId(id);
  if (!subject) {
    throw notFound(`Subject ${id} not found`);
  }
  return toSubjectResponse(subject);
}

export async function createSubject(payload) {
  await ensureUniqueSubjectName(payload.name);
  const created = await subjectRepository.createSubject({
    ...payload,
    legacyMongoId: allocateTransitionalMongoId(),
  });
  return toSubjectResponse(created);
}

export async function updateSubject(id, payload) {
  const existing = await subjectRepository.findByLegacyMongoId(id);
  if (!existing) {
    throw notFound(`Subject ${id} not found`);
  }

  await ensureUniqueSubjectName(payload.name, existing.id);
  const updated = await subjectRepository.updateById(existing.id, payload);
  return toSubjectResponse(updated);
}

export async function setSubjectArchivedStatus(id, archived) {
  const existing = await subjectRepository.findByLegacyMongoId(id);
  if (!existing) {
    throw notFound(`Subject ${id} not found`);
  }

  const updated = await withPgTransaction(async (client) => {
    const locked = await subjectRepository.findByIdForUpdate(existing.id, {
      executor: client,
    });
    if (!locked) {
      throw notFound(`Subject ${id} not found`);
    }
    const row = await subjectRepository.setArchivedById(locked.id, archived, {
      executor: client,
    });
    if (!row) {
      throw notFound(`Subject ${id} not found`);
    }
    return row;
  });

  return toSubjectResponse(updated);
}

/**
 * Atomically deletes a Subject and all dependent PostgreSQL records (Topics,
 * TopicPrerequisites, Questions, Resources, Enrollments, LessonProgress,
 * LessonResourceCompletions, QuizAttempts, QuizAttemptTopicScores, and
 * QuizAttemptQuestionResults) via ON DELETE CASCADE inside `withPgTransaction`.
 * Intentionally removes historical QuizAttempts belonging to the deleted Subject.
 * Rejected with 409 Conflict if discussion_posts reference the Subject.
 */
export async function deleteSubjectCascade(id) {
  const existing = await subjectRepository.findByLegacyMongoId(id);
  if (!existing) {
    throw notFound(`Subject ${id} not found`);
  }

  await withPgTransaction(async (client) => {
    const deleted = await subjectRepository.deleteById(existing.id, { executor: client });
    if (!deleted) {
      throw notFound(`Subject ${id} not found`);
    }
  });
}
