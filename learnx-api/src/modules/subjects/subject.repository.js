import { conflict } from '../../utils/ApiError.js';
import { assertObjectId } from '../../utils/objectId.js';
import {
  escapeSqlLikePattern,
  resolvePgExecutor,
  translatePgConstraintError,
} from '../../utils/pgRepositoryUtils.js';
import { assertUuid } from '../../utils/uuid.js';
import { mapSubjectRow } from './subject.mapper.js';

const SUBJECT_COLUMNS = `
  id,
  legacy_mongo_id,
  name,
  description,
  image,
  difficulty,
  is_archived,
  archived_at,
  created_at,
  updated_at
`;

const UNIQUE_MESSAGES = {
  uq_subjects_name_ci: 'A subject with this name already exists',
  legacy_mongo_id: 'A subject with this legacy MongoDB ID already exists',
};

export async function createSubject(
  { name, description = '', image = null, difficulty = null, legacyMongoId = null },
  { executor } = {}
) {
  if (legacyMongoId !== null && legacyMongoId !== undefined) {
    assertObjectId(legacyMongoId, 'legacyMongoId');
  }
  const db = resolvePgExecutor(executor);
  try {
    const result = await db.query(
      `
        INSERT INTO subjects (legacy_mongo_id, name, description, image, difficulty)
        VALUES ($1, $2, $3, $4, $5)
        RETURNING ${SUBJECT_COLUMNS}
      `,
      [legacyMongoId ?? null, String(name).trim(), String(description ?? '').trim(), image ?? null, difficulty ?? null]
    );
    return mapSubjectRow(result.rows[0]);
  } catch (err) {
    throw translatePgConstraintError(err, UNIQUE_MESSAGES);
  }
}

async function findOneBy(whereClause, value, { executor, lockMode = null } = {}) {
  const db = resolvePgExecutor(executor);
  const lockSql = lockMode === 'UPDATE' ? ' FOR UPDATE' : lockMode === 'SHARE' ? ' FOR SHARE' : '';
  const result = await db.query(
    `SELECT ${SUBJECT_COLUMNS} FROM subjects WHERE ${whereClause} LIMIT 1${lockSql}`,
    [value]
  );
  return mapSubjectRow(result.rows[0]);
}

export async function findById(id, { executor } = {}) {
  assertUuid(id, 'subjectId');
  return findOneBy('id = $1', id, { executor });
}

export async function findByIdForShare(id, { executor } = {}) {
  assertUuid(id, 'subjectId');
  return findOneBy('id = $1', id, { executor, lockMode: 'SHARE' });
}

export async function findByIdForUpdate(id, { executor } = {}) {
  assertUuid(id, 'subjectId');
  return findOneBy('id = $1', id, { executor, lockMode: 'UPDATE' });
}

export async function findByLegacyMongoId(legacyMongoId, { executor } = {}) {
  assertObjectId(legacyMongoId, 'subjectId');
  return findOneBy('legacy_mongo_id = $1', legacyMongoId, { executor });
}

export async function findByLegacyMongoIdForShare(legacyMongoId, { executor } = {}) {
  assertObjectId(legacyMongoId, 'subjectId');
  return findOneBy('legacy_mongo_id = $1', legacyMongoId, { executor, lockMode: 'SHARE' });
}

export async function findManyByLegacyMongoIds(legacyMongoIds, { executor } = {}) {
  const uniqueIds = [...new Set((legacyMongoIds || []).filter(Boolean).map(String))];
  if (uniqueIds.length === 0) return [];
  for (const id of uniqueIds) {
    assertObjectId(id, 'subjectId');
  }
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `SELECT ${SUBJECT_COLUMNS} FROM subjects WHERE legacy_mongo_id = ANY($1::varchar[])`,
    [uniqueIds]
  );
  return result.rows.map(mapSubjectRow);
}

export async function findManyByIds(ids, { executor } = {}) {
  const uniqueIds = [...new Set((ids || []).filter(Boolean).map(String))];
  if (uniqueIds.length === 0) return [];
  for (const id of uniqueIds) {
    assertUuid(id, 'subjectId');
  }
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `SELECT ${SUBJECT_COLUMNS} FROM subjects WHERE id = ANY($1::uuid[])`,
    [uniqueIds]
  );
  return result.rows.map(mapSubjectRow);
}

export async function findByNameCaseInsensitive(name, { excludeId = null, executor } = {}) {
  if (excludeId !== null) {
    assertUuid(excludeId, 'subjectId');
  }
  const db = resolvePgExecutor(executor);
  const normalized = String(name ?? '').trim();
  const result = excludeId
    ? await db.query(
        `SELECT ${SUBJECT_COLUMNS} FROM subjects WHERE LOWER(name) = LOWER($1) AND id <> $2 LIMIT 1`,
        [normalized, excludeId]
      )
    : await db.query(
        `SELECT ${SUBJECT_COLUMNS} FROM subjects WHERE LOWER(name) = LOWER($1) LIMIT 1`,
        [normalized]
      );
  return mapSubjectRow(result.rows[0]);
}

export async function list(
  { searchTerm, difficulty, page, limit, includeArchived = false } = {},
  { executor } = {}
) {
  const db = resolvePgExecutor(executor);
  const conditions = [];
  const params = [];

  if (!includeArchived) {
    conditions.push('is_archived = FALSE');
  }

  if (searchTerm) {
    params.push(`%${escapeSqlLikePattern(searchTerm)}%`);
    conditions.push(`(name ILIKE $${params.length} ESCAPE '\\' OR description ILIKE $${params.length} ESCAPE '\\')`);
  }
  if (difficulty) {
    params.push(difficulty);
    conditions.push(`difficulty = $${params.length}`);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const orderSql = 'ORDER BY created_at ASC, legacy_mongo_id ASC NULLS LAST, id ASC';

  const isPaginated = page !== undefined || limit !== undefined;
  if (!isPaginated) {
    const result = await db.query(
      `SELECT ${SUBJECT_COLUMNS} FROM subjects ${whereSql} ${orderSql}`,
      params
    );
    return { paginated: false, items: result.rows.map(mapSubjectRow) };
  }

  const currentPage = page ?? 1;
  const pageLimit = limit ?? 10;
  const offset = (currentPage - 1) * pageLimit;

  const limitParam = params.length + 1;
  const offsetParam = params.length + 2;

  const [itemsResult, countResult] = await Promise.all([
    db.query(
      `SELECT ${SUBJECT_COLUMNS} FROM subjects ${whereSql} ${orderSql} LIMIT $${limitParam} OFFSET $${offsetParam}`,
      [...params, pageLimit, offset]
    ),
    db.query(`SELECT COUNT(*)::int AS total FROM subjects ${whereSql}`, params),
  ]);

  const totalItems = Number(countResult.rows[0]?.total ?? 0);
  return {
    paginated: true,
    items: itemsResult.rows.map(mapSubjectRow),
    totalItems,
    page: currentPage,
    limit: pageLimit,
  };
}

export async function updateById(
  id,
  { name, description = '', image = null, difficulty = null },
  { executor } = {}
) {
  assertUuid(id, 'subjectId');
  const db = resolvePgExecutor(executor);
  try {
    const result = await db.query(
      `
        UPDATE subjects
        SET name = $2,
            description = $3,
            image = $4,
            difficulty = $5
        WHERE id = $1
        RETURNING ${SUBJECT_COLUMNS}
      `,
      [id, String(name).trim(), String(description ?? '').trim(), image ?? null, difficulty ?? null]
    );
    return mapSubjectRow(result.rows[0]);
  } catch (err) {
    throw translatePgConstraintError(err, UNIQUE_MESSAGES);
  }
}

export async function setArchivedById(id, archived, { executor } = {}) {
  assertUuid(id, 'subjectId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      UPDATE subjects
      SET is_archived = $2,
          archived_at = CASE WHEN $2 THEN NOW() ELSE NULL END
      WHERE id = $1
      RETURNING ${SUBJECT_COLUMNS}
    `,
    [id, Boolean(archived)]
  );
  return mapSubjectRow(result.rows[0]);
}

export async function deleteById(id, { executor } = {}) {
  assertUuid(id, 'subjectId');
  const db = resolvePgExecutor(executor);
  try {
    const result = await db.query(
      `DELETE FROM subjects WHERE id = $1 RETURNING ${SUBJECT_COLUMNS}`,
      [id]
    );
    return mapSubjectRow(result.rows[0]);
  } catch (err) {
    if (
      (err?.code === '23001' || err?.code === '23503') &&
      (err.table === 'discussion_posts' ||
        String(err.constraint || '') === 'discussion_posts_subject_id_fkey')
    ) {
      throw conflict('Subject has discussion history; archive the subject instead');
    }
    throw err;
  }
}

export async function countAll({ executor } = {}) {
  const db = resolvePgExecutor(executor);
  const result = await db.query('SELECT COUNT(*)::int AS total FROM subjects');
  return Number(result.rows[0]?.total ?? 0);
}

export async function insertBackfilled(
  {
    legacyMongoId,
    name,
    description = '',
    image = null,
    difficulty = null,
    createdAt = new Date(),
    updatedAt = createdAt,
  },
  { executor } = {}
) {
  assertObjectId(legacyMongoId, 'legacyMongoId');
  const db = resolvePgExecutor(executor);
  const existing = await findByLegacyMongoId(legacyMongoId, { executor: db });
  if (existing) {
    return { status: 'skipped_existing', record: existing };
  }

  try {
    const result = await db.query(
      `
        INSERT INTO subjects (
          legacy_mongo_id, name, description, image, difficulty, created_at, updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        RETURNING ${SUBJECT_COLUMNS}
      `,
      [
        legacyMongoId,
        String(name).trim(),
        String(description ?? '').trim(),
        image ?? null,
        difficulty ?? null,
        createdAt,
        updatedAt,
      ]
    );
    return { status: 'inserted', record: mapSubjectRow(result.rows[0]) };
  } catch (err) {
    throw translatePgConstraintError(err, UNIQUE_MESSAGES);
  }
}

export const subjectRepository = {
  createSubject,
  findById,
  findByIdForShare,
  findByIdForUpdate,
  findByLegacyMongoId,
  findByLegacyMongoIdForShare,
  findManyByLegacyMongoIds,
  findManyByIds,
  findByNameCaseInsensitive,
  list,
  updateById,
  setArchivedById,
  deleteById,
  countAll,
  insertBackfilled,
};
