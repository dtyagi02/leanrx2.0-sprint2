import { getPgPool } from '../../config/postgres.js';
import { conflict } from '../../utils/ApiError.js';
import { assertObjectId } from '../../utils/objectId.js';
import { assertUuid } from '../../utils/uuid.js';
import { ROLES } from './identity.constants.js';
import { mapUserRow } from './identity.mapper.js';

const BASE_USER_COLUMNS = `
  id,
  legacy_mongo_id,
  username,
  name,
  bio,
  role,
  can_moderate_social,
  blocked,
  token_version,
  created_at,
  updated_at
`;

const AUTH_USER_COLUMNS = `
  ${BASE_USER_COLUMNS},
  password_hash
`;

function resolveExecutor(executor) {
  return executor ?? getPgPool();
}

function normalizeUsername(username) {
  return String(username ?? '').trim().toLowerCase();
}

function translatePgWriteError(err) {
  if (err?.code !== '23505') {
    return err;
  }

  const constraint = String(err.constraint || '');
  if (constraint.includes('legacy_mongo_id')) {
    return conflict('A user with that legacy MongoDB ID already exists');
  }
  return conflict('An account with that username already exists');
}

export async function createUser(
  {
    username,
    name = '',
    passwordHash,
    role = ROLES.STUDENT,
    blocked = false,
    tokenVersion = 0,
    legacyMongoId = null,
  },
  { executor } = {}
) {
  const db = resolveExecutor(executor);
  const normalizedUsername = normalizeUsername(username);
  if (legacyMongoId !== null && legacyMongoId !== undefined) {
    assertObjectId(legacyMongoId, 'legacyMongoId');
  }

  try {
    const result = await db.query(
      `
        INSERT INTO users (
          legacy_mongo_id,
          username,
          name,
          password_hash,
          role,
          blocked,
          token_version
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        RETURNING ${BASE_USER_COLUMNS}
      `,
      [
        legacyMongoId ?? null,
        normalizedUsername,
        String(name ?? '').trim(),
        passwordHash,
        role,
        Boolean(blocked),
        Number(tokenVersion ?? 0),
      ]
    );
    return mapUserRow(result.rows[0]);
  } catch (err) {
    throw translatePgWriteError(err);
  }
}

export async function findById(id, { includePasswordHash = false, executor } = {}) {
  assertUuid(id, 'userId');
  const db = resolveExecutor(executor);
  const columns = includePasswordHash ? AUTH_USER_COLUMNS : BASE_USER_COLUMNS;
  const result = await db.query(
    `SELECT ${columns} FROM users WHERE id = $1 LIMIT 1`,
    [id]
  );
  return mapUserRow(result.rows[0], { includePasswordHash });
}

export async function findByLegacyMongoId(
  legacyMongoId,
  { includePasswordHash = false, executor } = {}
) {
  assertObjectId(legacyMongoId, 'legacyMongoId');
  const db = resolveExecutor(executor);
  const columns = includePasswordHash ? AUTH_USER_COLUMNS : BASE_USER_COLUMNS;
  const result = await db.query(
    `SELECT ${columns} FROM users WHERE legacy_mongo_id = $1 LIMIT 1`,
    [legacyMongoId]
  );
  return mapUserRow(result.rows[0], { includePasswordHash });
}

export async function findManyByLegacyMongoIds(legacyMongoIds, { executor } = {}) {
  const uniqueIds = [...new Set((legacyMongoIds || []).filter(Boolean).map(String))];
  if (uniqueIds.length === 0) {
    return [];
  }
  for (const legacyId of uniqueIds) {
    assertObjectId(legacyId, 'legacyMongoId');
  }

  const db = resolveExecutor(executor);
  const result = await db.query(
    `SELECT ${BASE_USER_COLUMNS} FROM users WHERE legacy_mongo_id = ANY($1::varchar[])`,
    [uniqueIds]
  );
  return result.rows.map((row) => mapUserRow(row));
}

export async function findByUsername(username, { includePasswordHash = false, executor } = {}) {
  const db = resolveExecutor(executor);
  const normalizedUsername = normalizeUsername(username);
  const columns = includePasswordHash ? AUTH_USER_COLUMNS : BASE_USER_COLUMNS;
  const result = await db.query(
    `SELECT ${columns} FROM users WHERE LOWER(username) = $1 LIMIT 1`,
    [normalizedUsername]
  );
  return mapUserRow(result.rows[0], { includePasswordHash });
}

export async function existsByUsername(username, { executor } = {}) {
  const db = resolveExecutor(executor);
  const normalizedUsername = normalizeUsername(username);
  const result = await db.query(
    'SELECT EXISTS(SELECT 1 FROM users WHERE LOWER(username) = $1) AS exists',
    [normalizedUsername]
  );
  return Boolean(result.rows[0]?.exists);
}

export async function listStudents({ executor } = {}) {
  const db = resolveExecutor(executor);
  const result = await db.query(
    `
      SELECT ${BASE_USER_COLUMNS}
      FROM users
      WHERE role = $1
      ORDER BY created_at ASC, id ASC
    `,
    [ROLES.STUDENT]
  );
  return result.rows.map((row) => mapUserRow(row));
}

export async function countStudents({ executor } = {}) {
  const db = resolveExecutor(executor);
  const result = await db.query(
    'SELECT COUNT(*)::int AS total FROM users WHERE role = $1',
    [ROLES.STUDENT]
  );
  return Number(result.rows[0]?.total ?? 0);
}

export async function countAllUsers({ executor } = {}) {
  const db = resolveExecutor(executor);
  const result = await db.query('SELECT COUNT(*)::int AS total FROM users');
  return Number(result.rows[0]?.total ?? 0);
}

export async function updateUserById(id, updates = {}, { executor } = {}) {
  assertUuid(id, 'userId');
  const db = resolveExecutor(executor);

  const assignments = [];
  const params = [id];

  if (updates.name !== undefined) {
    params.push(String(updates.name).trim());
    assignments.push(`name = $${params.length}`);
  }
  if (updates.bio !== undefined) {
    params.push(String(updates.bio).trim());
    assignments.push(`bio = $${params.length}`);
  }
  if (updates.role !== undefined) {
    params.push(updates.role);
    assignments.push(`role = $${params.length}`);
  }
  if (updates.blocked !== undefined) {
    params.push(Boolean(updates.blocked));
    assignments.push(`blocked = $${params.length}`);
  }
  if (updates.tokenVersion !== undefined) {
    params.push(Number(updates.tokenVersion));
    assignments.push(`token_version = $${params.length}`);
  }
  if (updates.legacyMongoId !== undefined) {
    if (updates.legacyMongoId !== null) {
      assertObjectId(updates.legacyMongoId, 'legacyMongoId');
    }
    params.push(updates.legacyMongoId);
    assignments.push(`legacy_mongo_id = $${params.length}`);
  }

  if (assignments.length === 0) {
    return findById(id, { executor });
  }

  try {
    const result = await db.query(
      `
        UPDATE users
        SET ${assignments.join(', ')}
        WHERE id = $1
        RETURNING ${BASE_USER_COLUMNS}
      `,
      params
    );
    return mapUserRow(result.rows[0]);
  } catch (err) {
    throw translatePgWriteError(err);
  }
}

export async function incrementTokenVersionById(id, { executor } = {}) {
  assertUuid(id, 'userId');
  const db = resolveExecutor(executor);
  const result = await db.query(
    `
      UPDATE users
      SET token_version = token_version + 1
      WHERE id = $1
      RETURNING ${BASE_USER_COLUMNS}
    `,
    [id]
  );
  return mapUserRow(result.rows[0]);
}

export async function incrementTokenVersionByLegacyMongoId(legacyMongoId, { executor } = {}) {
  assertObjectId(legacyMongoId, 'legacyMongoId');
  const db = resolveExecutor(executor);
  const result = await db.query(
    `
      UPDATE users
      SET token_version = token_version + 1
      WHERE legacy_mongo_id = $1
      RETURNING ${BASE_USER_COLUMNS}
    `,
    [legacyMongoId]
  );
  return mapUserRow(result.rows[0]);
}

export async function setBlockedStatusById(id, blocked, { executor } = {}) {
  assertUuid(id, 'userId');
  const db = resolveExecutor(executor);
  const incrementClause = blocked ? ', token_version = token_version + 1' : '';
  const result = await db.query(
    `
      UPDATE users
      SET blocked = $2${incrementClause}
      WHERE id = $1
      RETURNING ${BASE_USER_COLUMNS}
    `,
    [id, Boolean(blocked)]
  );
  return mapUserRow(result.rows[0]);
}

export async function setBlockedStatusByLegacyMongoId(legacyMongoId, blocked, { executor } = {}) {
  assertObjectId(legacyMongoId, 'legacyMongoId');
  const db = resolveExecutor(executor);
  const incrementClause = blocked ? ', token_version = token_version + 1' : '';
  const result = await db.query(
    `
      UPDATE users
      SET blocked = $2${incrementClause}
      WHERE legacy_mongo_id = $1
      RETURNING ${BASE_USER_COLUMNS}
    `,
    [legacyMongoId, Boolean(blocked)]
  );
  return mapUserRow(result.rows[0]);
}

export async function findCurrentSocialModerator({ executor, forUpdate = false } = {}) {
  const db = resolveExecutor(executor);
  const lockSql = forUpdate ? ' FOR UPDATE' : '';
  const result = await db.query(
    `SELECT ${BASE_USER_COLUMNS} FROM users WHERE can_moderate_social = TRUE LIMIT 1${lockSql}`
  );
  return mapUserRow(result.rows[0]);
}

export async function setSocialModeratorById(id, enabled, { executor } = {}) {
  assertUuid(id, 'userId');
  const db = resolveExecutor(executor);
  try {
    const result = await db.query(
      `
        UPDATE users
        SET can_moderate_social = $2
        WHERE id = $1
        RETURNING ${BASE_USER_COLUMNS}
      `,
      [id, Boolean(enabled)]
    );
    return mapUserRow(result.rows[0]);
  } catch (err) {
    if (err?.code === '23505' && String(err.constraint || '').includes('uq_users_single_social_moderator')) {
      throw conflict('Another ADMIN already holds social moderation privileges');
    }
    throw translatePgWriteError(err);
  }
}

/**
 * Idempotently inserts a backfilled MongoDB user into PostgreSQL.
 * Preserves legacy_mongo_id, password_hash, role, blocked, token_version,
 * and original timestamps.
 */
export async function insertBackfilledUser(
  {
    legacyMongoId,
    username,
    name = '',
    passwordHash,
    role = ROLES.STUDENT,
    blocked = false,
    tokenVersion = 0,
    createdAt = new Date(),
    updatedAt = createdAt,
  },
  { executor } = {}
) {
  assertObjectId(legacyMongoId, 'legacyMongoId');
  const db = resolveExecutor(executor);
  const normalizedUsername = normalizeUsername(username);

  const existingByLegacy = await findByLegacyMongoId(legacyMongoId, {
    includePasswordHash: true,
    executor: db,
  });
  if (existingByLegacy) {
    return { status: 'skipped_existing', user: existingByLegacy };
  }

  try {
    const result = await db.query(
      `
        INSERT INTO users (
          legacy_mongo_id,
          username,
          name,
          password_hash,
          role,
          blocked,
          token_version,
          created_at,
          updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        RETURNING ${AUTH_USER_COLUMNS}
      `,
      [
        legacyMongoId,
        normalizedUsername,
        String(name ?? '').trim(),
        passwordHash,
        role,
        Boolean(blocked),
        Number(tokenVersion ?? 0),
        createdAt,
        updatedAt,
      ]
    );
    return {
      status: 'inserted',
      user: mapUserRow(result.rows[0], { includePasswordHash: true }),
    };
  } catch (err) {
    throw translatePgWriteError(err);
  }
}

export const identityRepository = {
  createUser,
  findById,
  findByLegacyMongoId,
  findManyByLegacyMongoIds,
  findByUsername,
  existsByUsername,
  listStudents,
  countStudents,
  countAllUsers,
  updateUserById,
  incrementTokenVersionById,
  incrementTokenVersionByLegacyMongoId,
  setBlockedStatusById,
  setBlockedStatusByLegacyMongoId,
  findCurrentSocialModerator,
  setSocialModeratorById,
  insertBackfilledUser,
};
