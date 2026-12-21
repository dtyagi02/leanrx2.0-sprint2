import pg from 'pg';
import { env } from './env.js';

const { Pool } = pg;

let sharedPool = null;

/**
 * Builds and validates PostgreSQL Pool configuration from environment variables
 * (or explicit overrides). Never logs or includes secrets in thrown errors.
 */
export function buildPostgresPoolConfig(overrides = {}) {
  const host = String(overrides.host ?? env.PGHOST ?? '').trim();
  const port = Number(overrides.port ?? env.PGPORT);
  const database = String(overrides.database ?? env.PGDATABASE ?? '').trim();
  const user = String(overrides.user ?? env.PGUSER ?? '').trim();
  const rawPassword = overrides.password !== undefined ? overrides.password : env.PGPASSWORD;
  const max = Number(overrides.max ?? env.PGPOOL_MAX);
  const idleTimeoutMillis = Number(overrides.idleTimeoutMillis ?? env.PG_IDLE_TIMEOUT_MS);
  const connectionTimeoutMillis = Number(
    overrides.connectionTimeoutMillis ?? env.PG_CONNECTION_TIMEOUT_MS
  );

  if (!host) {
    throw new Error('Invalid PostgreSQL configuration: PGHOST is required');
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Invalid PostgreSQL configuration: PGPORT must be between 1 and 65535');
  }
  if (!database) {
    throw new Error('Invalid PostgreSQL configuration: PGDATABASE is required');
  }
  if (!user) {
    throw new Error('Invalid PostgreSQL configuration: PGUSER is required');
  }
  if (rawPassword !== undefined && typeof rawPassword !== 'string') {
    throw new Error('Invalid PostgreSQL configuration: PGPASSWORD must be a string');
  }
  const password = rawPassword ?? '';
  if (!Number.isInteger(max) || max < 1) {
    throw new Error('Invalid PostgreSQL configuration: PGPOOL_MAX must be a positive integer');
  }
  if (!Number.isInteger(idleTimeoutMillis) || idleTimeoutMillis < 0) {
    throw new Error('Invalid PostgreSQL configuration: PG_IDLE_TIMEOUT_MS must be >= 0');
  }
  if (!Number.isInteger(connectionTimeoutMillis) || connectionTimeoutMillis < 100) {
    throw new Error('Invalid PostgreSQL configuration: PG_CONNECTION_TIMEOUT_MS must be >= 100');
  }

  return {
    host,
    port,
    database,
    user,
    password,
    max,
    idleTimeoutMillis,
    connectionTimeoutMillis,
  };
}

/**
 * Ensures tests never target the development database (`learnx` / `env.PGDATABASE`).
 */
export function assertTestDatabaseName(databaseName, devDatabaseName = env.PGDATABASE) {
  const normalized = String(databaseName || '').trim();
  if (!normalized) {
    throw new Error('Test PostgreSQL database name is required');
  }
  if (normalized === devDatabaseName || normalized === 'learnx') {
    throw new Error(
      `Refusing to run PostgreSQL tests against development database "${normalized}"`
    );
  }
  return normalized;
}

export function buildTestPostgresPoolConfig(overrides = {}) {
  const testDb = assertTestDatabaseName(overrides.database ?? env.PG_TEST_DATABASE);
  return buildPostgresPoolConfig({
    ...overrides,
    database: testDb,
  });
}

/**
 * Returns the shared application PostgreSQL Pool instance, creating it lazily on first use.
 */
export function getPgPool(overrides = {}) {
  if (!sharedPool) {
    const config =
      env.NODE_ENV === 'test' && overrides.database === undefined
        ? buildTestPostgresPoolConfig(overrides)
        : buildPostgresPoolConfig(overrides);
    sharedPool = new Pool(config);
    sharedPool.on('error', (err) => {
      console.error(`[learnx-api] Unexpected PostgreSQL pool error: ${err?.message || 'unknown error'}`);
    });
  }
  return sharedPool;
}

/**
 * Probes PostgreSQL connectivity using `SELECT 1` without exposing credentials
 * or crashing the application when PostgreSQL is unavailable.
 */
export async function checkPostgresReadiness({ pool } = {}) {
  try {
    const targetPool = pool ?? getPgPool();
    await targetPool.query('SELECT 1');
    return { ready: true, status: 'connected' };
  } catch {
    return { ready: false, status: 'unavailable' };
  }
}

/**
 * Gracefully drains and closes the shared PostgreSQL Pool if initialized.
 */
export async function closePgPool() {
  if (!sharedPool) return;
  const poolToClose = sharedPool;
  sharedPool = null;
  await poolToClose.end();
}
