import { assertObjectId } from '../../utils/objectId.js';
import {
  resolvePgExecutor,
  translatePgConstraintError,
} from '../../utils/pgRepositoryUtils.js';
import { assertUuid } from '../../utils/uuid.js';
import { mapQuizAttemptRow } from './quizAttempt.mapper.js';

const ATTEMPT_SELECT = `
  qa.id,
  qa.legacy_mongo_id,
  qa.student_id,
  u.legacy_mongo_id AS student_legacy_mongo_id,
  qa.subject_id,
  s.legacy_mongo_id AS subject_legacy_mongo_id,
  qa.topic_id,
  t.legacy_mongo_id AS topic_legacy_mongo_id,
  qa.original_topic_id,
  qa.quiz_type,
  qa.score,
  qa.total,
  qa.correct_count,
  qa.incorrect_count,
  qa.attempted_at,
  qa.created_at,
  qa.updated_at
`;

const ATTEMPT_FROM = `
  FROM quiz_attempts qa
  INNER JOIN users u ON u.id = qa.student_id
  INNER JOIN subjects s ON s.id = qa.subject_id
  LEFT JOIN topics t ON t.id = qa.topic_id
`;

const UNIQUE_MESSAGES = {
  legacy_mongo_id: 'A quiz attempt with this legacy MongoDB ID already exists',
};

async function loadAttemptChildren(attemptIds, { executor } = {}) {
  if (!attemptIds || attemptIds.length === 0) {
    return {
      topicScoresByAttemptId: new Map(),
      questionResultsByAttemptId: new Map(),
    };
  }
  const db = resolvePgExecutor(executor);

  const [tsResult, qrResult] = await Promise.all([
    db.query(
      `
        SELECT
          ts.id,
          ts.attempt_id,
          ts.subject_id,
          ts.topic_id,
          t.legacy_mongo_id AS topic_legacy_mongo_id,
          ts.original_topic_id,
          ts.correct,
          ts.total,
          ts.score,
          ts.position
        FROM quiz_attempt_topic_scores ts
        LEFT JOIN topics t ON t.id = ts.topic_id
        WHERE ts.attempt_id = ANY($1::uuid[])
        ORDER BY ts.position ASC, ts.id ASC
      `,
      [attemptIds]
    ),
    db.query(
      `
        SELECT
          qr.id,
          qr.attempt_id,
          qr.question_id,
          q.legacy_mongo_id AS question_legacy_mongo_id,
          qr.original_question_id,
          qr.subject_id,
          s.legacy_mongo_id AS subject_legacy_mongo_id,
          qr.topic_id,
          t.legacy_mongo_id AS topic_legacy_mongo_id,
          qr.original_topic_id,
          qr.question_text,
          qr.options,
          qr.selected_answer,
          qr.correct_answer,
          qr.is_correct,
          qr.explanation,
          qr.position
        FROM quiz_attempt_question_results qr
        INNER JOIN subjects s ON s.id = qr.subject_id
        LEFT JOIN topics t ON t.id = qr.topic_id
        LEFT JOIN questions q ON q.id = qr.question_id
        WHERE qr.attempt_id = ANY($1::uuid[])
        ORDER BY qr.position ASC, qr.id ASC
      `,
      [attemptIds]
    ),
  ]);

  const topicScoresByAttemptId = new Map();
  for (const row of tsResult.rows) {
    if (!topicScoresByAttemptId.has(row.attempt_id)) {
      topicScoresByAttemptId.set(row.attempt_id, []);
    }
    topicScoresByAttemptId.get(row.attempt_id).push(row);
  }

  const questionResultsByAttemptId = new Map();
  for (const row of qrResult.rows) {
    if (!questionResultsByAttemptId.has(row.attempt_id)) {
      questionResultsByAttemptId.set(row.attempt_id, []);
    }
    questionResultsByAttemptId.get(row.attempt_id).push(row);
  }

  return { topicScoresByAttemptId, questionResultsByAttemptId };
}

async function hydrateAttempts(rows, { executor } = {}) {
  if (!rows || rows.length === 0) return [];
  const ids = rows.map((row) => row.id);
  const { topicScoresByAttemptId, questionResultsByAttemptId } = await loadAttemptChildren(ids, {
    executor,
  });

  return rows.map((row) =>
    mapQuizAttemptRow(
      row,
      topicScoresByAttemptId.get(row.id) || [],
      questionResultsByAttemptId.get(row.id) || []
    )
  );
}

/**
 * Append-only creation of an immutable QuizAttempt snapshot + child
 * `quiz_attempt_topic_scores` and `quiz_attempt_question_results` rows.
 */
export async function createAttempt(
  {
    legacyMongoId = null,
    studentId,
    subjectId,
    topicId = null,
    originalTopicId = null,
    quizType,
    score,
    total,
    correctCount,
    incorrectCount,
    attemptedAt = new Date(),
    createdAt,
    updatedAt,
    topicScores = [],
    questionResults = [],
  },
  { executor } = {}
) {
  assertUuid(studentId, 'studentId');
  assertUuid(subjectId, 'subjectId');
  if (topicId !== null) assertUuid(topicId, 'topicId');
  if (originalTopicId !== null) assertObjectId(originalTopicId, 'originalTopicId');
  if (legacyMongoId !== null && legacyMongoId !== undefined) {
    assertObjectId(legacyMongoId, 'legacyMongoId');
  }

  const db = resolvePgExecutor(executor);
  try {
    const attemptResult =
      createdAt && updatedAt
        ? await db.query(
            `
              INSERT INTO quiz_attempts (
                legacy_mongo_id, student_id, subject_id, topic_id, original_topic_id,
                quiz_type, score, total, correct_count, incorrect_count,
                attempted_at, created_at, updated_at
              )
              VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
              RETURNING id
            `,
            [
              legacyMongoId ?? null,
              studentId,
              subjectId,
              topicId,
              originalTopicId,
              quizType,
              score,
              total,
              correctCount,
              incorrectCount,
              attemptedAt,
              createdAt,
              updatedAt,
            ]
          )
        : await db.query(
            `
              INSERT INTO quiz_attempts (
                legacy_mongo_id, student_id, subject_id, topic_id, original_topic_id,
                quiz_type, score, total, correct_count, incorrect_count, attempted_at
              )
              VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
              RETURNING id
            `,
            [
              legacyMongoId ?? null,
              studentId,
              subjectId,
              topicId,
              originalTopicId,
              quizType,
              score,
              total,
              correctCount,
              incorrectCount,
              attemptedAt,
            ]
          );

    const attemptId = attemptResult.rows[0].id;

    for (let idx = 0; idx < topicScores.length; idx += 1) {
      const ts = topicScores[idx];
      if (ts.topicId !== null) assertUuid(ts.topicId, 'topicId');
      assertObjectId(ts.originalTopicId, 'originalTopicId');
      await db.query(
        `
          INSERT INTO quiz_attempt_topic_scores (
            attempt_id, subject_id, topic_id, original_topic_id,
            correct, total, score, position
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        `,
        [
          attemptId,
          subjectId,
          ts.topicId,
          ts.originalTopicId,
          ts.correct,
          ts.total,
          ts.score,
          idx,
        ]
      );
    }

    for (let idx = 0; idx < questionResults.length; idx += 1) {
      const qr = questionResults[idx];
      if (qr.questionId !== null) assertUuid(qr.questionId, 'questionId');
      assertObjectId(qr.originalQuestionId, 'originalQuestionId');
      if (qr.topicId !== null) assertUuid(qr.topicId, 'topicId');
      assertObjectId(qr.originalTopicId, 'originalTopicId');
      await db.query(
        `
          INSERT INTO quiz_attempt_question_results (
            attempt_id, question_id, original_question_id,
            subject_id, topic_id, original_topic_id,
            question_text, options, selected_answer, correct_answer,
            is_correct, explanation, position
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8::text[], $9, $10, $11, $12, $13)
        `,
        [
          attemptId,
          qr.questionId,
          qr.originalQuestionId,
          subjectId,
          qr.topicId,
          qr.originalTopicId,
          qr.questionText ?? null,
          qr.options ?? null,
          qr.selectedAnswer,
          qr.correctAnswer,
          Boolean(qr.correct),
          String(qr.explanation ?? ''),
          idx,
        ]
      );
    }

    return findById(attemptId, { executor: db });
  } catch (err) {
    throw translatePgConstraintError(err, UNIQUE_MESSAGES);
  }
}

export async function findById(id, { executor } = {}) {
  assertUuid(id, 'attemptId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `SELECT ${ATTEMPT_SELECT} ${ATTEMPT_FROM} WHERE qa.id = $1 LIMIT 1`,
    [id]
  );
  const hydrated = await hydrateAttempts(result.rows, { executor: db });
  return hydrated[0] ?? null;
}

export async function findByLegacyMongoId(legacyMongoId, { executor } = {}) {
  assertObjectId(legacyMongoId, 'attemptId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `SELECT ${ATTEMPT_SELECT} ${ATTEMPT_FROM} WHERE qa.legacy_mongo_id = $1 LIMIT 1`,
    [legacyMongoId]
  );
  const hydrated = await hydrateAttempts(result.rows, { executor: db });
  return hydrated[0] ?? null;
}

export async function queryAttempts(
  { studentId, subjectId, topicId, page, limit } = {},
  { executor } = {}
) {
  const db = resolvePgExecutor(executor);
  const conditions = [];
  const params = [];

  if (studentId) {
    assertUuid(studentId, 'studentId');
    params.push(studentId);
    conditions.push(`qa.student_id = $${params.length}`);
  }
  if (subjectId) {
    assertUuid(subjectId, 'subjectId');
    params.push(subjectId);
    conditions.push(`qa.subject_id = $${params.length}`);
  }
  if (topicId) {
    assertUuid(topicId, 'topicId');
    params.push(topicId);
    conditions.push(`qa.topic_id = $${params.length}`);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const orderSql = 'ORDER BY qa.attempted_at DESC, qa.legacy_mongo_id DESC NULLS LAST, qa.id DESC';

  const isPaginated = page !== undefined || limit !== undefined;
  if (!isPaginated) {
    const result = await db.query(
      `SELECT ${ATTEMPT_SELECT} ${ATTEMPT_FROM} ${whereSql} ${orderSql}`,
      params
    );
    const items = await hydrateAttempts(result.rows, { executor: db });
    return { paginated: false, items };
  }

  const currentPage = page ?? 1;
  const pageLimit = limit ?? 10;
  const offset = (currentPage - 1) * pageLimit;
  const limitParam = params.length + 1;
  const offsetParam = params.length + 2;

  const [itemsResult, countResult] = await Promise.all([
    db.query(
      `SELECT ${ATTEMPT_SELECT} ${ATTEMPT_FROM} ${whereSql} ${orderSql} LIMIT $${limitParam} OFFSET $${offsetParam}`,
      [...params, pageLimit, offset]
    ),
    db.query(`SELECT COUNT(*)::int AS total FROM quiz_attempts qa ${whereSql}`, params),
  ]);

  const items = await hydrateAttempts(itemsResult.rows, { executor: db });
  const totalItems = Number(countResult.rows[0]?.total ?? 0);
  return {
    paginated: true,
    items,
    totalItems,
    page: currentPage,
    limit: pageLimit,
  };
}

export async function aggregateStudentMetrics({ executor } = {}) {
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      SELECT
        COUNT(DISTINCT student_id)::int AS active_students,
        ROUND(AVG(score))::int AS average_accuracy
      FROM quiz_attempts
    `
  );
  const row = result.rows[0];
  if (!row || Number(row.active_students) === 0) {
    return { activeStudents: 0, averageAccuracy: null };
  }
  return {
    activeStudents: Number(row.active_students),
    averageAccuracy: row.average_accuracy == null ? null : Number(row.average_accuracy),
  };
}

export async function aggregateCountsByStudent({ executor } = {}) {
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      SELECT
        qa.student_id,
        u.legacy_mongo_id AS student_legacy_mongo_id,
        COUNT(*)::int AS attempts,
        ROUND(AVG(qa.score))::int AS accuracy
      FROM quiz_attempts qa
      INNER JOIN users u ON u.id = qa.student_id
      GROUP BY qa.student_id, u.legacy_mongo_id
    `
  );
  const stats = new Map();
  for (const row of result.rows) {
    stats.set(row.student_legacy_mongo_id || row.student_id, {
      attempts: Number(row.attempts ?? 0),
      accuracy: row.accuracy == null ? null : Number(row.accuracy),
    });
  }
  return stats;
}

export async function aggregateBySubject({ executor } = {}) {
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      SELECT
        qa.subject_id,
        s.legacy_mongo_id AS subject_legacy_mongo_id,
        COUNT(*)::int AS attempt_count,
        ROUND(AVG(qa.score))::int AS average_score
      FROM quiz_attempts qa
      INNER JOIN subjects s ON s.id = qa.subject_id
      GROUP BY qa.subject_id, s.legacy_mongo_id
    `
  );
  const stats = new Map();
  for (const row of result.rows) {
    stats.set(row.subject_legacy_mongo_id || row.subject_id, {
      attemptCount: Number(row.attempt_count ?? 0),
      averageScore: row.average_score == null ? null : Number(row.average_score),
    });
  }
  return stats;
}

export async function aggregateByTopic({ executor } = {}) {
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      SELECT
        ts.topic_id,
        COALESCE(t.legacy_mongo_id, ts.original_topic_id) AS external_topic_id,
        COUNT(*)::int AS attempt_count,
        ROUND(AVG(ts.score))::int AS average_score,
        COUNT(*) FILTER (WHERE ts.score < 60)::int AS needs_attention_count
      FROM quiz_attempt_topic_scores ts
      LEFT JOIN topics t ON t.id = ts.topic_id
      GROUP BY ts.topic_id, COALESCE(t.legacy_mongo_id, ts.original_topic_id)
    `
  );
  const stats = new Map();
  for (const row of result.rows) {
    stats.set(row.external_topic_id, {
      attemptCount: Number(row.attempt_count ?? 0),
      averageScore: row.average_score == null ? null : Number(row.average_score),
      needsAttentionCount: Number(row.needs_attention_count ?? 0),
    });
  }
  return stats;
}

export async function countAll({ studentId, subjectId, topicId, executor } = {}) {
  const db = resolvePgExecutor(executor);
  const clauses = [];
  const params = [];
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
  const result = await db.query(`SELECT COUNT(*)::int AS total FROM quiz_attempts ${whereClause}`, params);
  return Number(result.rows[0]?.total ?? 0);
}

export async function insertBackfilled(payload, { executor } = {}) {
  assertObjectId(payload.legacyMongoId, 'legacyMongoId');
  const db = resolvePgExecutor(executor);
  const existing = await findByLegacyMongoId(payload.legacyMongoId, { executor: db });
  if (existing) {
    return { status: 'skipped_existing', record: existing };
  }
  const created = await createAttempt(payload, { executor: db });
  return { status: 'inserted', record: created };
}

export const quizAttemptRepository = {
  createAttempt,
  findById,
  findByLegacyMongoId,
  queryAttempts,
  aggregateStudentMetrics,
  aggregateCountsByStudent,
  aggregateBySubject,
  aggregateByTopic,
  countAll,
  insertBackfilled,
};
