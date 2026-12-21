import { assertObjectId } from '../../utils/objectId.js';
import {
  resolvePgExecutor,
  translatePgConstraintError,
} from '../../utils/pgRepositoryUtils.js';
import { assertUuid } from '../../utils/uuid.js';
import { mapResourceRow } from './resource.mapper.js';

const RESOURCE_SELECT = `
  r.id,
  r.legacy_mongo_id,
  r.topic_id,
  t.legacy_mongo_id AS topic_legacy_mongo_id,
  r.title,
  r.description,
  r.type,
  r.url,
  r.estimated_minutes,
  r.created_at,
  r.updated_at
`;

const RESOURCE_FROM = `
  FROM resources r
  INNER JOIN topics t ON t.id = r.topic_id
`;

const UNIQUE_MESSAGES = {
  uq_resources_topic_title_ci: 'A resource with this title already exists in this topic',
  legacy_mongo_id: 'A resource with this legacy MongoDB ID already exists',
};

export async function createResource(
  { topicId, title, description = '', type = null, url, estimatedMinutes = null, legacyMongoId = null },
  { executor } = {}
) {
  assertUuid(topicId, 'topicId');
  if (legacyMongoId !== null && legacyMongoId !== undefined) {
    assertObjectId(legacyMongoId, 'legacyMongoId');
  }

  const db = resolvePgExecutor(executor);
  try {
    const inserted = await db.query(
      `
        INSERT INTO resources (
          legacy_mongo_id, topic_id, title, description, type, url, estimated_minutes
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        RETURNING id
      `,
      [
        legacyMongoId ?? null,
        topicId,
        String(title).trim(),
        String(description ?? '').trim(),
        type ?? null,
        String(url).trim(),
        estimatedMinutes ?? null,
      ]
    );
    return findById(inserted.rows[0].id, { executor: db });
  } catch (err) {
    throw translatePgConstraintError(err, UNIQUE_MESSAGES);
  }
}

export async function findById(id, { executor } = {}) {
  assertUuid(id, 'resourceId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `SELECT ${RESOURCE_SELECT} ${RESOURCE_FROM} WHERE r.id = $1 LIMIT 1`,
    [id]
  );
  return mapResourceRow(result.rows[0]);
}

export async function findByLegacyMongoId(legacyMongoId, { executor } = {}) {
  assertObjectId(legacyMongoId, 'resourceId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `SELECT ${RESOURCE_SELECT} ${RESOURCE_FROM} WHERE r.legacy_mongo_id = $1 LIMIT 1`,
    [legacyMongoId]
  );
  return mapResourceRow(result.rows[0]);
}

export async function findByTitleInTopicCaseInsensitive(
  topicId,
  title,
  { excludeId = null, executor } = {}
) {
  assertUuid(topicId, 'topicId');
  if (excludeId !== null) {
    assertUuid(excludeId, 'resourceId');
  }
  const db = resolvePgExecutor(executor);
  const normalized = String(title ?? '').trim();
  const result = excludeId
    ? await db.query(
        `
          SELECT ${RESOURCE_SELECT} ${RESOURCE_FROM}
          WHERE r.topic_id = $1 AND LOWER(r.title) = LOWER($2) AND r.id <> $3
          LIMIT 1
        `,
        [topicId, normalized, excludeId]
      )
    : await db.query(
        `
          SELECT ${RESOURCE_SELECT} ${RESOURCE_FROM}
          WHERE r.topic_id = $1 AND LOWER(r.title) = LOWER($2)
          LIMIT 1
        `,
        [topicId, normalized]
      );
  return mapResourceRow(result.rows[0]);
}

export async function list({ topicId, topicIds, enrolledSubjectIds } = {}, { executor } = {}) {
  const db = resolvePgExecutor(executor);

  if (topicId) {
    assertUuid(topicId, 'topicId');
    const result = await db.query(
      `
        SELECT ${RESOURCE_SELECT} ${RESOURCE_FROM}
        WHERE r.topic_id = $1
        ORDER BY r.created_at ASC, r.legacy_mongo_id ASC NULLS LAST, r.id ASC
      `,
      [topicId]
    );
    return result.rows.map(mapResourceRow);
  }

  if (Array.isArray(topicIds)) {
    if (topicIds.length === 0) return [];
    for (const tid of topicIds) {
      assertUuid(tid, 'topicId');
    }
    const result = await db.query(
      `
        SELECT ${RESOURCE_SELECT} ${RESOURCE_FROM}
        WHERE r.topic_id = ANY($1::uuid[])
        ORDER BY r.created_at ASC, r.legacy_mongo_id ASC NULLS LAST, r.id ASC
      `,
      [topicIds]
    );
    return result.rows.map(mapResourceRow);
  }

  if (Array.isArray(enrolledSubjectIds)) {
    if (enrolledSubjectIds.length === 0) return [];
    for (const sid of enrolledSubjectIds) {
      assertUuid(sid, 'subjectId');
    }
    const result = await db.query(
      `
        SELECT ${RESOURCE_SELECT} ${RESOURCE_FROM}
        WHERE t.subject_id = ANY($1::uuid[])
        ORDER BY r.created_at ASC, r.legacy_mongo_id ASC NULLS LAST, r.id ASC
      `,
      [enrolledSubjectIds]
    );
    return result.rows.map(mapResourceRow);
  }

  const result = await db.query(
    `
      SELECT ${RESOURCE_SELECT} ${RESOURCE_FROM}
      ORDER BY r.created_at ASC, r.legacy_mongo_id ASC NULLS LAST, r.id ASC
    `
  );
  return result.rows.map(mapResourceRow);
}

export async function updateById(
  id,
  { topicId, title, description = '', type = null, url, estimatedMinutes = null },
  { executor } = {}
) {
  assertUuid(id, 'resourceId');
  assertUuid(topicId, 'topicId');
  const db = resolvePgExecutor(executor);
  try {
    const updated = await db.query(
      `
        UPDATE resources
        SET topic_id = $2,
            title = $3,
            description = $4,
            type = $5,
            url = $6,
            estimated_minutes = $7
        WHERE id = $1
        RETURNING id
      `,
      [
        id,
        topicId,
        String(title).trim(),
        String(description ?? '').trim(),
        type ?? null,
        String(url).trim(),
        estimatedMinutes ?? null,
      ]
    );
    if (updated.rows.length === 0) return null;
    return findById(id, { executor: db });
  } catch (err) {
    throw translatePgConstraintError(err, UNIQUE_MESSAGES);
  }
}

export async function deleteById(id, { executor } = {}) {
  assertUuid(id, 'resourceId');
  const db = resolvePgExecutor(executor);
  const existing = await findById(id, { executor: db });
  if (!existing) return null;
  await db.query('DELETE FROM resources WHERE id = $1', [id]);
  return existing;
}

export async function countAll({ executor } = {}) {
  const db = resolvePgExecutor(executor);
  const result = await db.query('SELECT COUNT(*)::int AS total FROM resources');
  return Number(result.rows[0]?.total ?? 0);
}

export async function insertBackfilled(
  {
    legacyMongoId,
    topicId,
    title,
    description = '',
    type = null,
    url,
    estimatedMinutes = null,
    createdAt = new Date(),
    updatedAt = createdAt,
  },
  { executor } = {}
) {
  assertObjectId(legacyMongoId, 'legacyMongoId');
  assertUuid(topicId, 'topicId');
  const db = resolvePgExecutor(executor);
  const existing = await findByLegacyMongoId(legacyMongoId, { executor: db });
  if (existing) {
    return { status: 'skipped_existing', record: existing };
  }

  try {
    const result = await db.query(
      `
        INSERT INTO resources (
          legacy_mongo_id,
          topic_id,
          title,
          description,
          type,
          url,
          estimated_minutes,
          created_at,
          updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        RETURNING id
      `,
      [
        legacyMongoId,
        topicId,
        String(title).trim(),
        String(description ?? '').trim(),
        type ?? null,
        String(url).trim(),
        estimatedMinutes ?? null,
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

export const resourceRepository = {
  createResource,
  findById,
  findByLegacyMongoId,
  findByTitleInTopicCaseInsensitive,
  list,
  updateById,
  deleteById,
  countAll,
  insertBackfilled,
};
