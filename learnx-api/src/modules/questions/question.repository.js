import { assertObjectId } from '../../utils/objectId.js';
import {
  resolvePgExecutor,
  translatePgConstraintError,
} from '../../utils/pgRepositoryUtils.js';
import { assertUuid } from '../../utils/uuid.js';
import { mapQuestionRow } from './question.mapper.js';

const BASE_QUESTION_SELECT = `
  q.id,
  q.legacy_mongo_id,
  q.subject_id,
  s.legacy_mongo_id AS subject_legacy_mongo_id,
  q.topic_id,
  t.legacy_mongo_id AS topic_legacy_mongo_id,
  q.question,
  q.options,
  q.difficulty,
  q.created_at,
  q.updated_at
`;

const ADMIN_QUESTION_SELECT = `
  ${BASE_QUESTION_SELECT},
  q.correct_answer,
  q.explanation
`;

const QUESTION_FROM = `
  FROM questions q
  INNER JOIN subjects s ON s.id = q.subject_id
  INNER JOIN topics t ON t.id = q.topic_id
`;

const UNIQUE_MESSAGES = {
  legacy_mongo_id: 'A question with this legacy MongoDB ID already exists',
};

export async function createQuestion(
  {
    subjectId,
    topicId,
    question,
    options,
    correctAnswer,
    explanation = '',
    difficulty = null,
    legacyMongoId = null,
  },
  { executor } = {}
) {
  assertUuid(subjectId, 'subjectId');
  assertUuid(topicId, 'topicId');
  if (legacyMongoId !== null && legacyMongoId !== undefined) {
    assertObjectId(legacyMongoId, 'legacyMongoId');
  }

  const db = resolvePgExecutor(executor);
  try {
    const inserted = await db.query(
      `
        INSERT INTO questions (
          legacy_mongo_id,
          subject_id,
          topic_id,
          question,
          options,
          correct_answer,
          explanation,
          difficulty
        )
        VALUES ($1, $2, $3, $4, $5::text[], $6, $7, $8)
        RETURNING id
      `,
      [
        legacyMongoId ?? null,
        subjectId,
        topicId,
        String(question).trim(),
        options,
        Number(correctAnswer),
        String(explanation ?? '').trim(),
        difficulty ?? null,
      ]
    );
    return findById(inserted.rows[0].id, { includeAnswerFields: true, executor: db });
  } catch (err) {
    throw translatePgConstraintError(err, UNIQUE_MESSAGES);
  }
}

export async function findById(id, { includeAnswerFields = false, executor } = {}) {
  assertUuid(id, 'questionId');
  const db = resolvePgExecutor(executor);
  const columns = includeAnswerFields ? ADMIN_QUESTION_SELECT : BASE_QUESTION_SELECT;
  const result = await db.query(
    `SELECT ${columns} ${QUESTION_FROM} WHERE q.id = $1 LIMIT 1`,
    [id]
  );
  return mapQuestionRow(result.rows[0], { includeAnswerFields });
}

export async function findByLegacyMongoId(
  legacyMongoId,
  { includeAnswerFields = false, executor } = {}
) {
  assertObjectId(legacyMongoId, 'questionId');
  const db = resolvePgExecutor(executor);
  const columns = includeAnswerFields ? ADMIN_QUESTION_SELECT : BASE_QUESTION_SELECT;
  const result = await db.query(
    `SELECT ${columns} ${QUESTION_FROM} WHERE q.legacy_mongo_id = $1 LIMIT 1`,
    [legacyMongoId]
  );
  return mapQuestionRow(result.rows[0], { includeAnswerFields });
}

export async function findManyByLegacyMongoIds(
  legacyMongoIds,
  { includeAnswerFields = false, executor } = {}
) {
  const uniqueIds = [...new Set((legacyMongoIds || []).filter(Boolean).map(String))];
  if (uniqueIds.length === 0) return [];
  for (const id of uniqueIds) {
    assertObjectId(id, 'questionId');
  }
  const db = resolvePgExecutor(executor);
  const columns = includeAnswerFields ? ADMIN_QUESTION_SELECT : BASE_QUESTION_SELECT;
  const result = await db.query(
    `
      SELECT ${columns} ${QUESTION_FROM}
      WHERE q.legacy_mongo_id = ANY($1::varchar[])
      ORDER BY q.created_at ASC, q.id ASC
    `,
    [uniqueIds]
  );
  return result.rows.map((row) => mapQuestionRow(row, { includeAnswerFields }));
}

export async function list(
  { topicId, enrolledSubjectIds } = {},
  { includeAnswerFields = false, executor } = {}
) {
  const db = resolvePgExecutor(executor);
  const columns = includeAnswerFields ? ADMIN_QUESTION_SELECT : BASE_QUESTION_SELECT;

  if (topicId) {
    assertUuid(topicId, 'topicId');
    const result = await db.query(
      `
        SELECT ${columns} ${QUESTION_FROM}
        WHERE q.topic_id = $1
        ORDER BY q.created_at ASC, q.legacy_mongo_id ASC NULLS LAST, q.id ASC
      `,
      [topicId]
    );
    return result.rows.map((row) => mapQuestionRow(row, { includeAnswerFields }));
  }

  if (Array.isArray(enrolledSubjectIds)) {
    if (enrolledSubjectIds.length === 0) return [];
    for (const sid of enrolledSubjectIds) {
      assertUuid(sid, 'subjectId');
    }
    const result = await db.query(
      `
        SELECT ${columns} ${QUESTION_FROM}
        WHERE q.subject_id = ANY($1::uuid[])
        ORDER BY q.created_at ASC, q.legacy_mongo_id ASC NULLS LAST, q.id ASC
      `,
      [enrolledSubjectIds]
    );
    return result.rows.map((row) => mapQuestionRow(row, { includeAnswerFields }));
  }

  const result = await db.query(
    `
      SELECT ${columns} ${QUESTION_FROM}
      ORDER BY q.created_at ASC, q.legacy_mongo_id ASC NULLS LAST, q.id ASC
    `
  );
  return result.rows.map((row) => mapQuestionRow(row, { includeAnswerFields }));
}

export async function countByTopicId(topicId, { executor } = {}) {
  assertUuid(topicId, 'topicId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    'SELECT COUNT(*)::int AS total FROM questions WHERE topic_id = $1',
    [topicId]
  );
  return Number(result.rows[0]?.total ?? 0);
}

export async function countGroupedByTopicIds(topicIds, { executor } = {}) {
  const uniqueIds = [...new Set((topicIds || []).filter(Boolean).map(String))];
  if (uniqueIds.length === 0) return new Map();
  for (const tid of uniqueIds) {
    assertUuid(tid, 'topicId');
  }
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      SELECT q.topic_id, t.legacy_mongo_id, COUNT(*)::int AS total
      FROM questions q
      INNER JOIN topics t ON t.id = q.topic_id
      WHERE q.topic_id = ANY($1::uuid[])
      GROUP BY q.topic_id, t.legacy_mongo_id
    `,
    [uniqueIds]
  );
  const counts = new Map();
  for (const row of result.rows) {
    counts.set(row.legacy_mongo_id || row.topic_id, Number(row.total ?? 0));
  }
  return counts;
}

export async function updateById(
  id,
  { subjectId, topicId, question, options, correctAnswer, explanation = '', difficulty = null },
  { executor } = {}
) {
  assertUuid(id, 'questionId');
  assertUuid(subjectId, 'subjectId');
  assertUuid(topicId, 'topicId');
  const db = resolvePgExecutor(executor);
  try {
    const result = await db.query(
      `
        UPDATE questions
        SET subject_id = $2,
            topic_id = $3,
            question = $4,
            options = $5::text[],
            correct_answer = $6,
            explanation = $7,
            difficulty = $8
        WHERE id = $1
        RETURNING id
      `,
      [
        id,
        subjectId,
        topicId,
        String(question).trim(),
        options,
        Number(correctAnswer),
        String(explanation ?? '').trim(),
        difficulty ?? null,
      ]
    );
    if (result.rows.length === 0) return null;
    return findById(id, { includeAnswerFields: true, executor: db });
  } catch (err) {
    throw translatePgConstraintError(err, UNIQUE_MESSAGES);
  }
}

export async function deleteById(id, { executor } = {}) {
  assertUuid(id, 'questionId');
  const db = resolvePgExecutor(executor);
  const existing = await findById(id, { includeAnswerFields: true, executor: db });
  if (!existing) return null;
  await db.query('DELETE FROM questions WHERE id = $1', [id]);
  return existing;
}

export async function countAll({ executor } = {}) {
  const db = resolvePgExecutor(executor);
  const result = await db.query('SELECT COUNT(*)::int AS total FROM questions');
  return Number(result.rows[0]?.total ?? 0);
}

export async function insertBackfilled(
  {
    legacyMongoId,
    subjectId,
    topicId,
    question,
    options,
    correctAnswer,
    explanation = '',
    difficulty = null,
    createdAt = new Date(),
    updatedAt = createdAt,
  },
  { executor } = {}
) {
  assertObjectId(legacyMongoId, 'legacyMongoId');
  assertUuid(subjectId, 'subjectId');
  assertUuid(topicId, 'topicId');
  const db = resolvePgExecutor(executor);
  const existing = await findByLegacyMongoId(legacyMongoId, {
    includeAnswerFields: true,
    executor: db,
  });
  if (existing) {
    return { status: 'skipped_existing', record: existing };
  }

  try {
    const result = await db.query(
      `
        INSERT INTO questions (
          legacy_mongo_id,
          subject_id,
          topic_id,
          question,
          options,
          correct_answer,
          explanation,
          difficulty,
          created_at,
          updated_at
        )
        VALUES ($1, $2, $3, $4, $5::text[], $6, $7, $8, $9, $10)
        RETURNING id
      `,
      [
        legacyMongoId,
        subjectId,
        topicId,
        String(question).trim(),
        options,
        Number(correctAnswer),
        String(explanation ?? '').trim(),
        difficulty ?? null,
        createdAt,
        updatedAt,
      ]
    );
    const inserted = await findById(result.rows[0].id, {
      includeAnswerFields: true,
      executor: db,
    });
    return { status: 'inserted', record: inserted };
  } catch (err) {
    throw translatePgConstraintError(err, UNIQUE_MESSAGES);
  }
}

export const questionRepository = {
  createQuestion,
  findById,
  findByLegacyMongoId,
  findManyByLegacyMongoIds,
  list,
  countByTopicId,
  countGroupedByTopicIds,
  updateById,
  deleteById,
  countAll,
  insertBackfilled,
};
