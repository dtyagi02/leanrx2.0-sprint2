import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const MFE_DIR = path.resolve(__dirname, '../..');
export const ROOT_DIR = path.resolve(MFE_DIR, '..');
export const API_DIR = path.join(ROOT_DIR, 'learnx-api');
export const VITE_BIN = path.join(MFE_DIR, 'node_modules', 'vite', 'bin', 'vite.js');

export const DEFAULT_E2E_TEST_DATABASE = 'learnx_test';

export const EXPECTED_APPLIED_MIGRATIONS = [
  '0001_initial_infrastructure',
  '0002_identity_users',
  '0003_curriculum_and_enrollments',
  '0004_learning_progress_and_quiz_attempts',
  '0005_quiz_immutability_and_delete_hardening',
  '0006_social_profiles_and_follows',
  '0007_social_discussion_posts',
  '0008_social_comments_and_replies',
  '0009_social_post_likes',
  '0010_social_content_reports_and_moderation',
];

export const TRUNCATE_MUTABLE_TABLES_SQL =
  'TRUNCATE TABLE quiz_attempt_question_results, quiz_attempt_topic_scores, quiz_attempts, lesson_resource_completions, lesson_progress, enrollments, resources, questions, topic_prerequisites, topics, subjects, users RESTART IDENTITY CASCADE';

export function getE2eIdentities() {
  const adminUsername = String(process.env.DEMO_ADMIN_USERNAME || 'admin').trim().toLowerCase();
  const moderatorUsername = String(process.env.E2E_MODERATOR_USERNAME || 'e2e_moderator')
    .trim()
    .toLowerCase();

  if (moderatorUsername === adminUsername) {
    throw new Error(
      `E2E configuration error: E2E_MODERATOR_USERNAME ("${moderatorUsername}") must differ from ordinary DEMO_ADMIN_USERNAME ("${adminUsername}")`
    );
  }

  return {
    admin: {
      username: adminUsername,
      password: process.env.DEMO_ADMIN_PASSWORD || 'Admin@123',
    },
    student: {
      username: String(process.env.DEMO_STUDENT_USERNAME || 'student').trim().toLowerCase(),
      password: process.env.DEMO_STUDENT_PASSWORD || 'Student@123',
    },
    moderator: {
      username: moderatorUsername,
      password: process.env.E2E_MODERATOR_PASSWORD || 'Moderator@123',
      name: process.env.E2E_MODERATOR_NAME || 'E2E Social Moderator',
    },
  };
}

/**
 * Resolves PG_TEST_DATABASE without masking explicitly empty or whitespace-only values.
 * Only applies the documented default ('learnx_test') when PG_TEST_DATABASE is genuinely absent.
 */
export function resolveE2eTestDatabaseName(rawEnv = process.env) {
  if (!rawEnv || typeof rawEnv !== 'object') {
    throw new Error('Invalid E2E environment object');
  }

  const hasExplicitKey = Object.prototype.hasOwnProperty.call(rawEnv, 'PG_TEST_DATABASE');
  const rawValue = rawEnv.PG_TEST_DATABASE;

  if (!hasExplicitKey || rawValue === undefined) {
    return DEFAULT_E2E_TEST_DATABASE;
  }

  return rawValue === null ? '' : String(rawValue);
}

/**
 * Strictly validates that Playwright E2E targets only a dedicated, non-production,
 * non-development PostgreSQL test database before opening connections or running cleanup.
 */
export function assertSafeE2eDatabaseTarget({
  nodeEnv = process.env.NODE_ENV,
  pgDatabase = process.env.PGDATABASE ?? 'learnx',
  pgTestDatabase,
} = {}) {
  const normalizedEnv = String(nodeEnv ?? '').trim().toLowerCase();
  if (normalizedEnv === 'production' || normalizedEnv === 'prod') {
    throw new Error('Refusing to run E2E suite in production environment (NODE_ENV=production)');
  }
  if (normalizedEnv && normalizedEnv !== 'test') {
    throw new Error(
      `Refusing to run E2E suite when NODE_ENV is explicitly "${normalizedEnv}" instead of "test"`
    );
  }

  const normalizedDevDb = String(pgDatabase ?? '').trim();
  const rawTestDb = pgTestDatabase === undefined ? '' : pgTestDatabase === null ? '' : String(pgTestDatabase);
  const normalizedTestDb = rawTestDb.trim();

  if (!normalizedTestDb) {
    throw new Error(
      'Invalid E2E database configuration: PG_TEST_DATABASE must be explicitly non-empty and not whitespace-only'
    );
  }
  if (normalizedTestDb === 'learnx' || (normalizedDevDb && normalizedTestDb === normalizedDevDb)) {
    throw new Error(
      `Refusing to run E2E cleanup against development database "${normalizedTestDb}"`
    );
  }
  if (/prod/i.test(normalizedTestDb)) {
    throw new Error(
      `Refusing to run E2E cleanup against production-named database "${normalizedTestDb}"`
    );
  }
  if (!/^[a-z0-9_]+_test$/i.test(normalizedTestDb)) {
    throw new Error(
      `Refusing to run E2E suite against ambiguous database "${normalizedTestDb}": expected "<name>_test" naming convention (e.g. "learnx_test")`
    );
  }

  return normalizedTestDb;
}

/**
 * Single authoritative entry point used by global-setup.mjs and fixture helpers
 * to resolve and strictly validate the E2E database environment before any DB call.
 */
export function resolveValidatedE2eEnvironment(rawEnv = process.env) {
  const candidateTestDb = resolveE2eTestDatabaseName(rawEnv);
  const hasExplicitDevDb =
    rawEnv &&
    typeof rawEnv === 'object' &&
    Object.prototype.hasOwnProperty.call(rawEnv, 'PGDATABASE') &&
    rawEnv.PGDATABASE !== undefined;
  const candidateDevDb = hasExplicitDevDb ? rawEnv.PGDATABASE : 'learnx';

  return assertSafeE2eDatabaseTarget({
    nodeEnv: rawEnv?.NODE_ENV,
    pgDatabase: candidateDevDb,
    pgTestDatabase: candidateTestDb,
  });
}

export async function importApiModule(relativePathFromSrc) {
  const targetPath = path.join(API_DIR, 'src', relativePathFromSrc);
  return import(pathToFileURL(targetPath).href);
}

export function verifyBuiltDistArtifacts() {
  const requiredFiles = [
    path.join(MFE_DIR, 'dist', 'admin', 'assets', 'remoteEntry.js'),
    path.join(MFE_DIR, 'dist', 'student', 'assets', 'remoteEntry.js'),
    path.join(MFE_DIR, 'dist', 'host', 'index.html'),
  ];

  const missing = requiredFiles.filter((filePath) => !fs.existsSync(filePath));
  if (missing.length > 0) {
    throw new Error(
      `Missing production MFE build artifacts (${missing.map((f) => path.relative(MFE_DIR, f)).join(', ')}). Run "npm --prefix learnx-mfe run build" before running test:e2e.`
    );
  }
}

export async function assertConnectedTestDatabase(pool, expectedDbName) {
  const res = await pool.query('SELECT current_database() AS db');
  const actualDb = res.rows[0]?.db;
  if (actualDb !== expectedDbName) {
    throw new Error(
      `PostgreSQL connection mismatch: expected test database "${expectedDbName}", connected to "${actualDb}"`
    );
  }
  return actualDb;
}

export async function verifyModeratorFixtureInvariants(pool, moderatorUsername, adminUsername) {
  const modRowsRes = await pool.query(
    `SELECT id, username, role, can_moderate_social AS "canModerateSocial", blocked
     FROM users
     WHERE can_moderate_social = TRUE`
  );
  if (modRowsRes.rows.length !== 1) {
    throw new Error(
      `Expected exactly 1 designated social moderator in test database, found ${modRowsRes.rows.length}`
    );
  }

  const designated = modRowsRes.rows[0];
  if (designated.username !== moderatorUsername) {
    throw new Error(
      `Expected designated moderator "${moderatorUsername}", found "${designated.username}"`
    );
  }
  if (designated.role !== 'ADMIN' || designated.blocked) {
    throw new Error(
      `Designated moderator "${designated.username}" must be an unblocked ADMIN (role=${designated.role}, blocked=${designated.blocked})`
    );
  }

  const adminRes = await pool.query(
    `SELECT username, role, can_moderate_social AS "canModerateSocial", blocked
     FROM users
     WHERE LOWER(username) = LOWER($1)
     LIMIT 1`,
    [adminUsername]
  );
  const ordinaryAdmin = adminRes.rows[0];
  if (!ordinaryAdmin || ordinaryAdmin.role !== 'ADMIN' || ordinaryAdmin.canModerateSocial !== false) {
    throw new Error(
      `Seeded ordinary admin "${adminUsername}" must remain ADMIN with can_moderate_social = FALSE`
    );
  }

  return { designated, ordinaryAdmin };
}

export async function ensureE2eModeratorAndDemoFixtures({ resetMutableData = false } = {}) {
  const preValidatedTarget = resolveValidatedE2eEnvironment(process.env);

  process.env.NODE_ENV = 'test';
  process.env.PG_TEST_DATABASE = preValidatedTarget;

  const [
    { env },
    { assertTestDatabaseName, buildTestPostgresPoolConfig, checkPostgresReadiness, getPgPool },
    { getMigrationStatus, runMigrations },
    { seedDemoAccounts },
    { seedCurriculum },
    { configureSocialModerator },
    { BCRYPT_ROUNDS, ROLES },
    { identityRepository },
    { allocateTransitionalMongoId },
  ] = await Promise.all([
    importApiModule('config/env.js'),
    importApiModule('config/postgres.js'),
    importApiModule('database/scripts/migrate.js'),
    importApiModule('seed/adminSeeder.js'),
    importApiModule('seed/curriculumSeeder.js'),
    importApiModule('database/scripts/assignSocialModerator.js'),
    importApiModule('modules/identity/identity.constants.js'),
    importApiModule('modules/identity/identity.repository.js'),
    importApiModule('modules/identity/identity.service.js'),
  ]);

  const validatedDb = assertSafeE2eDatabaseTarget({
    nodeEnv: env.NODE_ENV,
    pgDatabase: env.PGDATABASE,
    pgTestDatabase: env.PG_TEST_DATABASE,
  });
  assertTestDatabaseName(validatedDb, env.PGDATABASE);
  const testPoolConfig = buildTestPostgresPoolConfig({ database: validatedDb });

  await runMigrations({ direction: 'up', useTestDatabase: true, logger: null });
  const migrationStatus = await getMigrationStatus({ useTestDatabase: true });
  if (migrationStatus.database !== validatedDb) {
    throw new Error(
      `Migration status DB mismatch: expected "${validatedDb}", got "${migrationStatus.database}"`
    );
  }
  if (migrationStatus.pending.length > 0) {
    throw new Error(
      `Unapplied migrations in "${validatedDb}": ${migrationStatus.pending.join(', ')}`
    );
  }

  const readiness = await checkPostgresReadiness();
  if (!readiness.ready) {
    throw new Error(`PostgreSQL test database "${validatedDb}" is unavailable for E2E execution`);
  }

  const pool = getPgPool();
  await assertConnectedTestDatabase(pool, testPoolConfig.database);

  if (resetMutableData) {
    await pool.query(TRUNCATE_MUTABLE_TABLES_SQL);
  }

  const identities = getE2eIdentities();
  await seedDemoAccounts({ enabled: true });
  await seedCurriculum({ enabled: true });

  const existingMod = await identityRepository.existsByUsername(identities.moderator.username);
  if (!existingMod) {
    const bcryptModule = await import(
      pathToFileURL(path.join(API_DIR, 'node_modules', 'bcryptjs', 'index.js')).href
    );
    const bcrypt = bcryptModule.default || bcryptModule;
    const passwordHash = await bcrypt.hash(identities.moderator.password, BCRYPT_ROUNDS);
    await identityRepository.createUser({
      username: identities.moderator.username,
      name: identities.moderator.name,
      passwordHash,
      role: ROLES.ADMIN,
      legacyMongoId: allocateTransitionalMongoId(),
    });
  }

  const moderatorResult = await configureSocialModerator({
    username: identities.moderator.username,
    transfer: true,
    useTestDatabase: true,
  });

  const verification = await verifyModeratorFixtureInvariants(
    pool,
    identities.moderator.username,
    identities.admin.username
  );

  return {
    database: validatedDb,
    migrationStatus,
    identities,
    moderatorResult,
    verification,
  };
}

export function createRunToken(prefix = 'e2e') {
  return `${prefix}_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
}

/**
 * Captures existing audit-log IDs in `learnx_test` prior to an E2E scenario so tests can
 * isolate newly created audit entries despite append-only retention across runs.
 */
export async function capturePgAuditBaseline(pool) {
  const res = await pool.query('SELECT id FROM moderation_audit_logs');
  return new Set(res.rows.map((row) => row.id));
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesExactRunToken(text, runToken) {
  if (!text) return false;
  const pattern = new RegExp(
    `(?:^|[^A-Za-z0-9_-])${escapeRegExp(runToken)}(?=$|[^A-Za-z0-9_-])`
  );
  return pattern.test(String(text));
}

/**
 * Filters audit logs down to newly created rows (absent from `baselineIds`) matching `runToken`
 * on token boundaries inside audit reason or target snapshot fields.
 * Throws if `runToken` is missing, empty, whitespace-only, or not a string.
 */
export function filterRunAuditLogs(logs = [], { baselineIds = new Set(), runToken } = {}) {
  if (typeof runToken !== 'string' || !runToken.trim()) {
    throw new Error('Invalid E2E audit filter: non-empty string "runToken" is required');
  }
  const token = runToken.trim();
  const safeLogs = Array.isArray(logs) ? logs : [];
  const baselineSet =
    baselineIds instanceof Set ? baselineIds : new Set(Array.isArray(baselineIds) ? baselineIds : []);

  return safeLogs.filter((entry) => {
    if (!entry || !entry.id || baselineSet.has(entry.id)) {
      return false;
    }

    const candidateFields = [
      entry.reason,
      entry.targetTitleSnapshot,
      entry.target_title_snapshot,
      entry.targetBodySnapshot,
      entry.target_body_snapshot,
      entry.reportDetailsSnapshot,
      entry.report_details_snapshot,
      entry.targetAuthorUsernameSnapshot,
      entry.target_author_username_snapshot,
      entry.targetSubjectNameSnapshot,
      entry.target_subject_name_snapshot,
    ];

    return candidateFields.some((field) => matchesExactRunToken(field, token));
  });
}

/**
 * Traverses cursor-paginated `GET /api/admin/moderation/audit-logs` pages until all matching
 * run entries are found (stopping early when `stopWhenFound` is true) or pagination is exhausted.
 */
export async function fetchRunAuditLogsViaApi({
  request,
  baseURL = 'http://127.0.0.1:8080',
  cookies,
  baselineIds = new Set(),
  runToken,
  pageLimit = 20,
  origin = 'http://localhost:5000',
  stopWhenFound = true,
  maxPages = 100,
}) {
  if (typeof runToken !== 'string' || !runToken.trim()) {
    throw new Error('Invalid E2E audit query: non-empty string "runToken" is required');
  }

  let cursor = null;
  let pagesFetched = 0;
  let exhausted = false;
  const matched = [];
  const visitedCursors = new Set();

  while (pagesFetched < maxPages) {
    const params = new URLSearchParams({ limit: String(pageLimit) });
    if (cursor) {
      params.set('cursor', cursor);
    }

    const res = await request.get(`${baseURL}/api/admin/moderation/audit-logs?${params.toString()}`, {
      headers: {
        Origin: origin,
        Cookie: cookies,
      },
    });
    if (res.status() !== 200) {
      throw new Error(`Audit-log API pagination failed with HTTP ${res.status()}`);
    }

    const payload = await res.json();
    pagesFetched += 1;

    const pageMatches = filterRunAuditLogs(payload.items || [], {
      baselineIds,
      runToken,
    });
    matched.push(...pageMatches);

    if (stopWhenFound && matched.length > 0) {
      break;
    }

    if (!payload.hasNextPage || !payload.nextCursor) {
      exhausted = true;
      break;
    }
    if (visitedCursors.has(payload.nextCursor)) {
      throw new Error('Audit-log API pagination loop detected (duplicate cursor)');
    }
    visitedCursors.add(payload.nextCursor);
    cursor = payload.nextCursor;
  }

  return {
    items: matched,
    pagesFetched,
    exhausted,
  };
}
