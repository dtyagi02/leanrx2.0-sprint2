import { assertObjectId } from '../../utils/objectId.js';
import {
  resolvePgExecutor,
  translatePgConstraintError,
} from '../../utils/pgRepositoryUtils.js';
import { assertUuid, isValidUuid } from '../../utils/uuid.js';
import { mapTopicRow } from './topic.mapper.js';

const TOPIC_SELECT = `
  t.id,
  t.legacy_mongo_id,
  t.subject_id,
  s.legacy_mongo_id AS subject_legacy_mongo_id,
  t.name,
  t.description,
  t.order_index,
  t.difficulty,
  t.estimated_minutes,
  t.prerequisites,
  t.created_at,
  t.updated_at
`;

const TOPIC_FROM = `
  FROM topics t
  INNER JOIN subjects s ON s.id = t.subject_id
`;

const UNIQUE_MESSAGES = {
  uq_topics_subject_name_ci: 'A topic with this name already exists in this subject',
  legacy_mongo_id: 'A topic with this legacy MongoDB ID already exists',
};

function parsePrerequisiteTokens(raw) {
  if (!raw || typeof raw !== 'string') return [];
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === 'none') return [];
  return [...new Set(trimmed.split(',').map((token) => token.trim()).filter(Boolean))];
}

/**
 * Synchronizes normalized `topic_prerequisites` FK edges for a topic within the
 * same subject whenever prerequisite tokens match sibling topic names, legacy
 * MongoDB IDs, or PostgreSQL UUIDs. Never inserts self-references.
 */
export async function syncTopicPrerequisites(
  topicId,
  subjectId,
  prerequisitesText,
  { executor } = {}
) {
  assertUuid(topicId, 'topicId');
  assertUuid(subjectId, 'subjectId');
  const db = resolvePgExecutor(executor);

  await db.query('DELETE FROM topic_prerequisites WHERE topic_id = $1', [topicId]);

  const tokens = parsePrerequisiteTokens(prerequisitesText);
  if (tokens.length === 0) {
    return [];
  }

  const siblingsResult = await db.query(
    `
      SELECT id, legacy_mongo_id, name
      FROM topics
      WHERE subject_id = $1 AND id <> $2
    `,
    [subjectId, topicId]
  );

  const byUuid = new Map();
  const byLegacy = new Map();
  const byLowerName = new Map();
  for (const row of siblingsResult.rows) {
    byUuid.set(String(row.id), row.id);
    if (row.legacy_mongo_id) {
      byLegacy.set(String(row.legacy_mongo_id), row.id);
    }
    byLowerName.set(String(row.name).trim().toLowerCase(), row.id);
  }

  const matchedIds = new Set();
  for (const token of tokens) {
    if (isValidUuid(token) && byUuid.has(token)) {
      matchedIds.add(byUuid.get(token));
    } else if (byLegacy.has(token)) {
      matchedIds.add(byLegacy.get(token));
    } else if (byLowerName.has(token.toLowerCase())) {
      matchedIds.add(byLowerName.get(token.toLowerCase()));
    }
  }

  if (matchedIds.size === 0) {
    return [];
  }

  const idsToInsert = [...matchedIds];
  await db.query(
    `
      INSERT INTO topic_prerequisites (topic_id, prerequisite_topic_id)
      SELECT $1, prereq_id
      FROM UNNEST($2::uuid[]) AS prereq_id
      ON CONFLICT DO NOTHING
    `,
    [topicId, idsToInsert]
  );

  return idsToInsert;
}

export async function getPrerequisiteTopicIds(topicId, { executor } = {}) {
  assertUuid(topicId, 'topicId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    'SELECT prerequisite_topic_id FROM topic_prerequisites WHERE topic_id = $1 ORDER BY prerequisite_topic_id ASC',
    [topicId]
  );
  return result.rows.map((r) => r.prerequisite_topic_id);
}

export async function createTopic(
  {
    subjectId,
    name,
    description = '',
    order = 1,
    difficulty = null,
    estimatedMinutes = null,
    prerequisites = null,
    legacyMongoId = null,
  },
  { executor } = {}
) {
  assertUuid(subjectId, 'subjectId');
  if (legacyMongoId !== null && legacyMongoId !== undefined) {
    assertObjectId(legacyMongoId, 'legacyMongoId');
  }

  const db = resolvePgExecutor(executor);
  try {
    const inserted = await db.query(
      `
        INSERT INTO topics (
          legacy_mongo_id,
          subject_id,
          name,
          description,
          order_index,
          difficulty,
          estimated_minutes,
          prerequisites
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        RETURNING id
      `,
      [
        legacyMongoId ?? null,
        subjectId,
        String(name).trim(),
        String(description ?? '').trim(),
        Number(order ?? 1),
        difficulty ?? null,
        estimatedMinutes ?? null,
        prerequisites ?? null,
      ]
    );
    const createdId = inserted.rows[0].id;
    await syncTopicPrerequisites(createdId, subjectId, prerequisites, { executor: db });
    return findById(createdId, { executor: db });
  } catch (err) {
    throw translatePgConstraintError(err, UNIQUE_MESSAGES);
  }
}

export async function findById(id, { executor } = {}) {
  assertUuid(id, 'topicId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `SELECT ${TOPIC_SELECT} ${TOPIC_FROM} WHERE t.id = $1 LIMIT 1`,
    [id]
  );
  return mapTopicRow(result.rows[0]);
}

export async function findByLegacyMongoId(legacyMongoId, { executor } = {}) {
  assertObjectId(legacyMongoId, 'topicId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `SELECT ${TOPIC_SELECT} ${TOPIC_FROM} WHERE t.legacy_mongo_id = $1 LIMIT 1`,
    [legacyMongoId]
  );
  return mapTopicRow(result.rows[0]);
}

export async function findManyByLegacyMongoIds(legacyMongoIds, { executor } = {}) {
  const uniqueIds = [...new Set((legacyMongoIds || []).filter(Boolean).map(String))];
  if (uniqueIds.length === 0) return [];
  for (const id of uniqueIds) {
    assertObjectId(id, 'topicId');
  }
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      SELECT ${TOPIC_SELECT} ${TOPIC_FROM}
      WHERE t.legacy_mongo_id = ANY($1::varchar[])
      ORDER BY t.order_index ASC, t.created_at ASC, t.id ASC
    `,
    [uniqueIds]
  );
  return result.rows.map(mapTopicRow);
}

export async function findByNameInSubjectCaseInsensitive(
  subjectId,
  name,
  { excludeId = null, executor } = {}
) {
  assertUuid(subjectId, 'subjectId');
  if (excludeId !== null) {
    assertUuid(excludeId, 'topicId');
  }
  const db = resolvePgExecutor(executor);
  const normalized = String(name ?? '').trim();
  const result = excludeId
    ? await db.query(
        `
          SELECT ${TOPIC_SELECT} ${TOPIC_FROM}
          WHERE t.subject_id = $1 AND LOWER(t.name) = LOWER($2) AND t.id <> $3
          LIMIT 1
        `,
        [subjectId, normalized, excludeId]
      )
    : await db.query(
        `
          SELECT ${TOPIC_SELECT} ${TOPIC_FROM}
          WHERE t.subject_id = $1 AND LOWER(t.name) = LOWER($2)
          LIMIT 1
        `,
        [subjectId, normalized]
      );
  return mapTopicRow(result.rows[0]);
}

export async function list({ subjectId, subjectIds } = {}, { executor } = {}) {
  const db = resolvePgExecutor(executor);
  if (subjectId) {
    assertUuid(subjectId, 'subjectId');
    const result = await db.query(
      `
        SELECT ${TOPIC_SELECT} ${TOPIC_FROM}
        WHERE t.subject_id = $1
        ORDER BY t.order_index ASC, t.created_at ASC, t.legacy_mongo_id ASC NULLS LAST, t.id ASC
      `,
      [subjectId]
    );
    return result.rows.map(mapTopicRow);
  }

  if (Array.isArray(subjectIds)) {
    if (subjectIds.length === 0) return [];
    for (const sid of subjectIds) {
      assertUuid(sid, 'subjectId');
    }
    const result = await db.query(
      `
        SELECT ${TOPIC_SELECT} ${TOPIC_FROM}
        WHERE t.subject_id = ANY($1::uuid[])
        ORDER BY t.order_index ASC, t.created_at ASC, t.legacy_mongo_id ASC NULLS LAST, t.id ASC
      `,
      [subjectIds]
    );
    return result.rows.map(mapTopicRow);
  }

  const result = await db.query(
    `
      SELECT ${TOPIC_SELECT} ${TOPIC_FROM}
      ORDER BY t.order_index ASC, t.created_at ASC, t.legacy_mongo_id ASC NULLS LAST, t.id ASC
    `
  );
  return result.rows.map(mapTopicRow);
}

export async function updateById(
  id,
  { name, description = '', order = 1, difficulty = null, estimatedMinutes = null, prerequisites = null },
  { executor } = {}
) {
  assertUuid(id, 'topicId');
  const db = resolvePgExecutor(executor);
  try {
    const updated = await db.query(
      `
        UPDATE topics
        SET name = $2,
            description = $3,
            order_index = $4,
            difficulty = $5,
            estimated_minutes = $6,
            prerequisites = $7
        WHERE id = $1
        RETURNING id, subject_id
      `,
      [
        id,
        String(name).trim(),
        String(description ?? '').trim(),
        Number(order ?? 1),
        difficulty ?? null,
        estimatedMinutes ?? null,
        prerequisites ?? null,
      ]
    );
    if (updated.rows.length === 0) {
      return null;
    }
    await syncTopicPrerequisites(id, updated.rows[0].subject_id, prerequisites, { executor: db });
    return findById(id, { executor: db });
  } catch (err) {
    throw translatePgConstraintError(err, UNIQUE_MESSAGES);
  }
}

export async function deleteById(id, { executor } = {}) {
  assertUuid(id, 'topicId');
  const db = resolvePgExecutor(executor);
  const existing = await findById(id, { executor: db });
  if (!existing) return null;
  await db.query('DELETE FROM topics WHERE id = $1', [id]);
  return existing;
}

export async function countAll({ executor } = {}) {
  const db = resolvePgExecutor(executor);
  const result = await db.query('SELECT COUNT(*)::int AS total FROM topics');
  return Number(result.rows[0]?.total ?? 0);
}

export async function insertBackfilled(
  {
    legacyMongoId,
    subjectId,
    name,
    description = '',
    order = 1,
    difficulty = null,
    estimatedMinutes = null,
    prerequisites = null,
    createdAt = new Date(),
    updatedAt = createdAt,
  },
  { executor } = {}
) {
  assertObjectId(legacyMongoId, 'legacyMongoId');
  assertUuid(subjectId, 'subjectId');
  const db = resolvePgExecutor(executor);
  const existing = await findByLegacyMongoId(legacyMongoId, { executor: db });
  if (existing) {
    return { status: 'skipped_existing', record: existing };
  }

  try {
    const result = await db.query(
      `
        INSERT INTO topics (
          legacy_mongo_id,
          subject_id,
          name,
          description,
          order_index,
          difficulty,
          estimated_minutes,
          prerequisites,
          created_at,
          updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        RETURNING id
      `,
      [
        legacyMongoId,
        subjectId,
        String(name).trim(),
        String(description ?? '').trim(),
        Number(order ?? 1),
        difficulty ?? null,
        estimatedMinutes ?? null,
        prerequisites ?? null,
        createdAt,
        updatedAt,
      ]
    );
    const inserted = await findById(result.rows[0].id, { executor: db });
    return { status: 'inserted', record: inserted };
  } catch (err) {
    throw translatePgConstraintError(err, UNIQUE_MESSAGES);
  }
}

export const topicRepository = {
  createTopic,
  findById,
  findByLegacyMongoId,
  findManyByLegacyMongoIds,
  findByNameInSubjectCaseInsensitive,
  list,
  updateById,
  deleteById,
  syncTopicPrerequisites,
  getPrerequisiteTopicIds,
  countAll,
  insertBackfilled,
};
