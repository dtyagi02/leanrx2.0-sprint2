import { assertObjectId } from '../../utils/objectId.js';
import {
  resolvePgExecutor,
  translatePgConstraintError,
} from '../../utils/pgRepositoryUtils.js';
import { assertUuid } from '../../utils/uuid.js';
import { mapLessonProgressRow } from './progress.mapper.js';

const PROGRESS_SELECT = `
  lp.id,
  lp.legacy_mongo_id,
  lp.student_id,
  u.legacy_mongo_id AS student_legacy_mongo_id,
  lp.enrollment_id,
  e.legacy_mongo_id AS enrollment_legacy_mongo_id,
  lp.subject_id,
  s.legacy_mongo_id AS subject_legacy_mongo_id,
  lp.topic_id,
  t.legacy_mongo_id AS topic_legacy_mongo_id,
  lp.completed,
  lp.completed_at,
  lp.last_accessed_at,
  lp.best_quiz_score,
  lp.last_quiz_score,
  lp.quiz_passed,
  lp.last_quiz_at,
  lp.created_at,
  lp.updated_at
`;

const PROGRESS_FROM = `
  FROM lesson_progress lp
  INNER JOIN users u ON u.id = lp.student_id
  INNER JOIN enrollments e ON e.id = lp.enrollment_id
  INNER JOIN subjects s ON s.id = lp.subject_id
  INNER JOIN topics t ON t.id = lp.topic_id
`;

const UNIQUE_MESSAGES = {
  uq_lesson_progress_student_topic: 'Progress record already exists for student and topic',
  legacy_mongo_id: 'A progress record with this legacy MongoDB ID already exists',
};

async function loadResourceCompletions(progressIds, { executor } = {}) {
  if (!progressIds || progressIds.length === 0) {
    return new Map();
  }
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      SELECT
        lrc.lesson_progress_id,
        lrc.resource_id,
        r.legacy_mongo_id AS resource_legacy_mongo_id
      FROM lesson_resource_completions lrc
      INNER JOIN resources r ON r.id = lrc.resource_id
      WHERE lrc.lesson_progress_id = ANY($1::uuid[])
      ORDER BY lrc.completed_at ASC, lrc.resource_id ASC
    `,
    [progressIds]
  );

  const grouped = new Map();
  for (const row of result.rows) {
    if (!grouped.has(row.lesson_progress_id)) {
      grouped.set(row.lesson_progress_id, []);
    }
    grouped.get(row.lesson_progress_id).push({
      resourceId: row.resource_id,
      resourceLegacyMongoId: row.resource_legacy_mongo_id ?? null,
    });
  }
  return grouped;
}

async function hydrateRows(rows, { executor } = {}) {
  if (!rows || rows.length === 0) return [];
  const ids = rows.map((row) => row.id);
  const completionsByProgressId = await loadResourceCompletions(ids, { executor });
  return rows.map((row) =>
    mapLessonProgressRow(row, completionsByProgressId.get(row.id) || [])
  );
}

/**
 * Idempotently inserts or updates lastAccessedAt on a `(student_id, topic_id)`
 * lesson_progress row and acquires a `FOR UPDATE` row lock inside an active
 * transaction. Caller must lock the parent `enrollments` row first to keep
 * global parent->child locking order deadlock-free.
 */
export async function upsertAndLockForTopic(
  {
    studentId,
    enrollmentId,
    subjectId,
    topicId,
    lastAccessedAt = new Date(),
    legacyMongoId = null,
  },
  { executor } = {}
) {
  assertUuid(studentId, 'studentId');
  assertUuid(enrollmentId, 'enrollmentId');
  assertUuid(subjectId, 'subjectId');
  assertUuid(topicId, 'topicId');
  if (legacyMongoId !== null && legacyMongoId !== undefined) {
    assertObjectId(legacyMongoId, 'legacyMongoId');
  }

  const db = resolvePgExecutor(executor);
  try {
    const upsertResult = await db.query(
      `
        INSERT INTO lesson_progress (
          legacy_mongo_id,
          student_id,
          enrollment_id,
          subject_id,
          topic_id,
          last_accessed_at
        )
        VALUES ($1, $2, $3, $4, $5, $6)
        ON CONFLICT (student_id, topic_id) DO UPDATE
        SET last_accessed_at = GREATEST(lesson_progress.last_accessed_at, EXCLUDED.last_accessed_at)
        RETURNING id
      `,
      [legacyMongoId ?? null, studentId, enrollmentId, subjectId, topicId, lastAccessedAt]
    );
    const progressId = upsertResult.rows[0].id;
    await db.query('SELECT id FROM lesson_progress WHERE id = $1 FOR UPDATE', [progressId]);
    return findById(progressId, { executor: db });
  } catch (err) {
    throw translatePgConstraintError(err, UNIQUE_MESSAGES);
  }
}

export async function addResourceCompletion(
  { progressId, topicId, resourceId, completedAt = new Date() },
  { executor } = {}
) {
  assertUuid(progressId, 'progressId');
  assertUuid(topicId, 'topicId');
  assertUuid(resourceId, 'resourceId');
  const db = resolvePgExecutor(executor);
  try {
    await db.query(
      `
        INSERT INTO lesson_resource_completions (
          lesson_progress_id, topic_id, resource_id, completed_at
        )
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (lesson_progress_id, resource_id) DO NOTHING
      `,
      [progressId, topicId, resourceId, completedAt]
    );
  } catch (err) {
    throw translatePgConstraintError(err);
  }
}

export async function updateTopicState(
  id,
  {
    completed,
    completedAt,
    lastAccessedAt,
    bestQuizScore,
    lastQuizScore,
    quizPassed,
    lastQuizAt,
  },
  { executor } = {}
) {
  assertUuid(id, 'progressId');
  const db = resolvePgExecutor(executor);
  const assignments = [];
  const params = [id];

  if (completed !== undefined) {
    params.push(Boolean(completed));
    assignments.push(`completed = $${params.length}`);
  }
  if (completedAt !== undefined) {
    params.push(completedAt ?? null);
    assignments.push(`completed_at = $${params.length}`);
  }
  if (lastAccessedAt !== undefined) {
    params.push(lastAccessedAt);
    assignments.push(`last_accessed_at = $${params.length}`);
  }
  if (bestQuizScore !== undefined) {
    params.push(bestQuizScore ?? null);
    assignments.push(`best_quiz_score = $${params.length}`);
  }
  if (lastQuizScore !== undefined) {
    params.push(lastQuizScore ?? null);
    assignments.push(`last_quiz_score = $${params.length}`);
  }
  if (quizPassed !== undefined) {
    params.push(Boolean(quizPassed));
    assignments.push(`quiz_passed = $${params.length}`);
  }
  if (lastQuizAt !== undefined) {
    params.push(lastQuizAt ?? null);
    assignments.push(`last_quiz_at = $${params.length}`);
  }

  if (assignments.length === 0) {
    return findById(id, { executor: db });
  }

  try {
    const result = await db.query(
      `
        UPDATE lesson_progress
        SET ${assignments.join(', ')}
        WHERE id = $1
        RETURNING id
      `,
      params
    );
    if (result.rows.length === 0) return null;
    return findById(id, { executor: db });
  } catch (err) {
    throw translatePgConstraintError(err);
  }
}

export async function findById(id, { executor } = {}) {
  assertUuid(id, 'progressId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `SELECT ${PROGRESS_SELECT} ${PROGRESS_FROM} WHERE lp.id = $1 LIMIT 1`,
    [id]
  );
  const hydrated = await hydrateRows(result.rows, { executor: db });
  return hydrated[0] ?? null;
}

export async function findByLegacyMongoId(legacyMongoId, { executor } = {}) {
  assertObjectId(legacyMongoId, 'progressId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `SELECT ${PROGRESS_SELECT} ${PROGRESS_FROM} WHERE lp.legacy_mongo_id = $1 LIMIT 1`,
    [legacyMongoId]
  );
  const hydrated = await hydrateRows(result.rows, { executor: db });
  return hydrated[0] ?? null;
}

export async function findByStudentAndTopic(studentId, topicId, { executor } = {}) {
  assertUuid(studentId, 'studentId');
  assertUuid(topicId, 'topicId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      SELECT ${PROGRESS_SELECT} ${PROGRESS_FROM}
      WHERE lp.student_id = $1 AND lp.topic_id = $2
      LIMIT 1
    `,
    [studentId, topicId]
  );
  const hydrated = await hydrateRows(result.rows, { executor: db });
  return hydrated[0] ?? null;
}

export async function findByStudentAndSubject(studentId, subjectId, { executor } = {}) {
  assertUuid(studentId, 'studentId');
  assertUuid(subjectId, 'subjectId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      SELECT ${PROGRESS_SELECT} ${PROGRESS_FROM}
      WHERE lp.student_id = $1 AND lp.subject_id = $2
      ORDER BY t.order_index ASC, lp.created_at ASC
    `,
    [studentId, subjectId]
  );
  return hydrateRows(result.rows, { executor: db });
}

export async function findByStudentId(studentId, { executor } = {}) {
  assertUuid(studentId, 'studentId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      SELECT ${PROGRESS_SELECT} ${PROGRESS_FROM}
      WHERE lp.student_id = $1
      ORDER BY lp.last_accessed_at DESC, lp.created_at ASC
    `,
    [studentId]
  );
  return hydrateRows(result.rows, { executor: db });
}

export async function countCompletedByStudentAndSubjects(studentId, subjectIds, { executor } = {}) {
  assertUuid(studentId, 'studentId');
  if (!subjectIds || subjectIds.length === 0) return new Map();
  for (const sid of subjectIds) {
    assertUuid(sid, 'subjectId');
  }
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      SELECT
        lp.subject_id,
        s.legacy_mongo_id AS subject_legacy_mongo_id,
        COUNT(*)::int AS completed_count
      FROM lesson_progress lp
      INNER JOIN subjects s ON s.id = lp.subject_id
      WHERE lp.student_id = $1 AND lp.subject_id = ANY($2::uuid[]) AND lp.completed = TRUE
      GROUP BY lp.subject_id, s.legacy_mongo_id
    `,
    [studentId, subjectIds]
  );
  const counts = new Map();
  for (const row of result.rows) {
    counts.set(row.subject_legacy_mongo_id || row.subject_id, Number(row.completed_count ?? 0));
  }
  return counts;
}

export async function countCompletedTopicsByStudentForSubject(subjectId, { executor } = {}) {
  assertUuid(subjectId, 'subjectId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      SELECT
        lp.student_id,
        u.legacy_mongo_id AS student_legacy_mongo_id,
        COUNT(*)::int AS completed_count
      FROM lesson_progress lp
      INNER JOIN users u ON u.id = lp.student_id
      WHERE lp.subject_id = $1 AND lp.completed = TRUE
      GROUP BY lp.student_id, u.legacy_mongo_id
    `,
    [subjectId]
  );
  const counts = new Map();
  for (const row of result.rows) {
    counts.set(row.student_legacy_mongo_id || row.student_id, Number(row.completed_count ?? 0));
  }
  return counts;
}

export async function countAll({ completedOnly = false, studentId, subjectId, topicId, executor } = {}) {
  const db = resolvePgExecutor(executor);
  const clauses = [];
  const params = [];
  if (completedOnly) {
    clauses.push('completed = TRUE');
  }
  if (studentId !== undefined) {
    assertUuid(studentId, 'studentId');
    params.push(studentId);
    clauses.push(`student_id = $${params.length}`);
  }
  if (subjectId !== undefined) {
    assertUuid(subjectId, 'subjectId');
    params.push(subjectId);
    clauses.push(`subject_id = $${params.length}`);
  }
  if (topicId !== undefined) {
    assertUuid(topicId, 'topicId');
    params.push(topicId);
    clauses.push(`topic_id = $${params.length}`);
  }
  const whereClause = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const result = await db.query(`SELECT COUNT(*)::int AS total FROM lesson_progress ${whereClause}`, params);
  return Number(result.rows[0]?.total ?? 0);
}

export async function insertBackfilled(
  {
    legacyMongoId,
    studentId,
    enrollmentId,
    subjectId,
    topicId,
    completedResourcePgIds = [],
    completed = false,
    completedAt = null,
    lastAccessedAt = new Date(),
    bestQuizScore = null,
    lastQuizScore = null,
    quizPassed = false,
    lastQuizAt = null,
    createdAt = new Date(),
    updatedAt = createdAt,
  },
  { executor } = {}
) {
  assertObjectId(legacyMongoId, 'legacyMongoId');
  assertUuid(studentId, 'studentId');
  assertUuid(enrollmentId, 'enrollmentId');
  assertUuid(subjectId, 'subjectId');
  assertUuid(topicId, 'topicId');

  const db = resolvePgExecutor(executor);
  const existing = await findByLegacyMongoId(legacyMongoId, { executor: db });
  if (existing) {
    return { status: 'skipped_existing', record: existing };
  }

  try {
    const inserted = await db.query(
      `
        INSERT INTO lesson_progress (
          legacy_mongo_id,
          student_id,
          enrollment_id,
          subject_id,
          topic_id,
          completed,
          completed_at,
          last_accessed_at,
          best_quiz_score,
          last_quiz_score,
          quiz_passed,
          last_quiz_at,
          created_at,
          updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
        RETURNING id
      `,
      [
        legacyMongoId,
        studentId,
        enrollmentId,
        subjectId,
        topicId,
        Boolean(completed),
        completedAt ?? null,
        lastAccessedAt,
        bestQuizScore ?? null,
        lastQuizScore ?? null,
        Boolean(quizPassed),
        lastQuizAt ?? null,
        createdAt,
        updatedAt,
      ]
    );
    const progressId = inserted.rows[0].id;

    for (const resourcePgId of completedResourcePgIds) {
      await addResourceCompletion(
        {
          progressId,
          topicId,
          resourceId: resourcePgId,
          completedAt: completedAt || updatedAt || createdAt,
        },
        { executor: db }
      );
    }

    const hydrated = await findById(progressId, { executor: db });
    return { status: 'inserted', record: hydrated };
  } catch (err) {
    throw translatePgConstraintError(err, UNIQUE_MESSAGES);
  }
}

export const progressRepository = {
  upsertAndLockForTopic,
  addResourceCompletion,
  updateTopicState,
  findById,
  findByLegacyMongoId,
  findByStudentAndTopic,
  findByStudentAndSubject,
  findByStudentId,
  countCompletedByStudentAndSubjects,
  countCompletedTopicsByStudentForSubject,
  countAll,
  insertBackfilled,
};
