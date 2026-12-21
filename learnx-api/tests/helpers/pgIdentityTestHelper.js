import bcrypt from 'bcryptjs';
import { assertTestDatabaseName, buildTestPostgresPoolConfig, getPgPool } from '../../src/config/postgres.js';
import { runMigrations } from '../../src/database/scripts/migrate.js';
import { BCRYPT_ROUNDS, ROLES } from '../../src/modules/identity/identity.constants.js';
import { getExternalUserId } from '../../src/modules/identity/identity.mapper.js';
import { identityRepository } from '../../src/modules/identity/identity.repository.js';
import { allocateTransitionalMongoId } from '../../src/modules/identity/identity.service.js';

let migrationsVerified = false;

export async function ensurePgIdentityTestSchema() {
  if (migrationsVerified) {
    return;
  }
  const testConfig = buildTestPostgresPoolConfig();
  assertTestDatabaseName(testConfig.database);
  await runMigrations({ direction: 'up', useTestDatabase: true, logger: null });
  migrationsVerified = true;
}

export async function clearPgUsers() {
  await ensurePgIdentityTestSchema();
  const testConfig = buildTestPostgresPoolConfig();
  assertTestDatabaseName(testConfig.database);
  const pool = getPgPool();
  await pool.query(
    'TRUNCATE TABLE quiz_attempt_question_results, quiz_attempt_topic_scores, quiz_attempts, lesson_resource_completions, lesson_progress, enrollments, resources, questions, topic_prerequisites, topics, subjects, users RESTART IDENTITY CASCADE',
  );
}

export async function createPgUser({
  username,
  name = 'Test User',
  password = 'Password123!',
  passwordHash,
  role = ROLES.STUDENT,
  blocked = false,
  tokenVersion = 0,
  legacyMongoId,
}) {
  await ensurePgIdentityTestSchema();
  const hash = passwordHash ?? (await bcrypt.hash(password, BCRYPT_ROUNDS));
  const created = await identityRepository.createUser({
    username: username.trim().toLowerCase(),
    name,
    passwordHash: hash,
    role,
    blocked,
    tokenVersion,
    legacyMongoId: legacyMongoId === undefined ? allocateTransitionalMongoId() : legacyMongoId,
  });

  return {
    ...created,
    pgId: created.id,
    id: getExternalUserId(created),
  };
}

export async function findPgUserByExternalId(externalId, options = {}) {
  const user = await identityRepository.findByLegacyMongoId(externalId, options);
  if (!user) return null;
  return {
    ...user,
    pgId: user.id,
    id: getExternalUserId(user),
  };
}

export async function findPgUserByUsername(username, options = {}) {
  const user = await identityRepository.findByUsername(username, options);
  if (!user) return null;
  return {
    ...user,
    pgId: user.id,
    id: getExternalUserId(user),
  };
}

export async function updatePgUserByExternalId(externalId, updates = {}) {
  const existing = await identityRepository.findByLegacyMongoId(externalId);
  if (!existing) {
    return null;
  }

  let latest = existing;
  const directUpdates = {};
  if (updates.name !== undefined) directUpdates.name = updates.name;
  if (updates.role !== undefined) directUpdates.role = updates.role;
  if (updates.blocked !== undefined) directUpdates.blocked = updates.blocked;
  if (updates.tokenVersion !== undefined) directUpdates.tokenVersion = updates.tokenVersion;

  if (Object.keys(directUpdates).length > 0) {
    latest = await identityRepository.updateUserById(existing.id, directUpdates);
  }
  if (updates.incrementTokenVersion) {
    latest = await identityRepository.incrementTokenVersionById(existing.id);
  }

  return {
    ...latest,
    pgId: latest.id,
    id: getExternalUserId(latest),
  };
}
