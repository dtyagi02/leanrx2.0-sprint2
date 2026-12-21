import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  buildPostgresPoolConfig,
  buildTestPostgresPoolConfig,
  checkPostgresReadiness,
} from '../src/config/postgres.js';
import { getMigrationStatus, runMigrations } from '../src/database/scripts/migrate.js';
import { withPgTransaction } from '../src/utils/postgresTransaction.js';

const { Pool } = pg;

describe('Phase 1: PostgreSQL Live Integration Tests (learnx_test)', () => {
  const testConfig = buildTestPostgresPoolConfig();
  let testPool;

  beforeAll(async () => {
    if (!testConfig.password) {
      throw new Error(
        `PostgreSQL test configuration error for database "${testConfig.database}": PGPASSWORD is empty or missing. ` +
          'Configure PGPASSWORD in learnx-api/.env (used by both learnx and learnx_test under PGUSER) before running PostgreSQL integration tests.'
      );
    }

    testPool = new Pool(testConfig);
    try {
      await testPool.query('SELECT 1');
    } catch (err) {
      await testPool.end().catch(() => {});
      testPool = null;
      throw new Error(
        `PostgreSQL test connection failed for database "${testConfig.database}" at ${testConfig.host}:${testConfig.port}. ` +
          'Ensure PostgreSQL is running (as a local PostgreSQL service or via Docker Compose) and verify PGHOST, PGPORT, PGUSER, PGPASSWORD, and PG_TEST_DATABASE in learnx-api/.env. ' +
          `Reason: ${err?.message || err?.code || 'connection failed'}`
      );
    }
  });

  afterAll(async () => {
    if (testPool) {
      await testPool.end();
    }
  });

  it('connects to isolated learnx_test database and executes SELECT 1', async () => {
    const result = await testPool.query('SELECT current_database() AS db, 1 AS ok');
    expect(result.rows[0]).toEqual({ db: testConfig.database, ok: 1 });

    const readiness = await checkPostgresReadiness({ pool: testPool });
    expect(readiness).toEqual({ ready: true, status: 'connected' });
  });

  it('executes node-pg-migrate up, status, and down migrations cleanly on learnx_test', async () => {
    await runMigrations({ direction: 'up', poolConfig: testConfig, logger: null });

    const afterUp = await getMigrationStatus({ poolConfig: testConfig });
    expect(afterUp.database).toBe(testConfig.database);
    expect(afterUp.applied.some((m) => m.name === '0001_initial_infrastructure')).toBe(true);
    expect(afterUp.pending).toEqual([]);

    const uuidResult = await testPool.query('SELECT gen_random_uuid()::text AS uuid');
    expect(uuidResult.rows[0].uuid).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
    );

    const latestApplied = afterUp.applied.at(-1).name;
    await runMigrations({ direction: 'down', count: 1, poolConfig: testConfig, logger: null });
    const afterDown = await getMigrationStatus({ poolConfig: testConfig });
    expect(afterDown.pending).toContain(latestApplied);

    await runMigrations({ direction: 'up', poolConfig: testConfig, logger: null });
  });

  it('commits and rolls back real PostgreSQL transactions while releasing clients', async () => {
    await testPool.query('CREATE TEMP TABLE IF NOT EXISTS phase1_tx_check (val TEXT NOT NULL)');
    // Use a regular unlogged scratch table cleaned up in finally so multiple pool clients see committed state
    await testPool.query('CREATE TABLE IF NOT EXISTS _phase1_tx_probe (id SERIAL PRIMARY KEY, val TEXT NOT NULL)');
    try {
      await testPool.query('TRUNCATE TABLE _phase1_tx_probe');

      await withPgTransaction(
        async (client) => {
          await client.query('INSERT INTO _phase1_tx_probe (val) VALUES ($1)', ['committed']);
        },
        { pool: testPool }
      );

      await expect(
        withPgTransaction(
          async (client) => {
            await client.query('INSERT INTO _phase1_tx_probe (val) VALUES ($1)', ['rolled-back']);
            throw new Error('Intentional rollback test error');
          },
          { pool: testPool }
        )
      ).rejects.toThrow('Intentional rollback test error');

      const rows = await testPool.query('SELECT val FROM _phase1_tx_probe ORDER BY id ASC');
      expect(rows.rows).toEqual([{ val: 'committed' }]);
    } finally {
      await testPool.query('DROP TABLE IF EXISTS _phase1_tx_probe');
    }
  });

  it('reports unavailable safely when targeting an unreachable PostgreSQL port', async () => {
    const unreachablePool = new Pool(
      buildPostgresPoolConfig({
        host: '127.0.0.1',
        port: 59999,
        database: testConfig.database,
        connectionTimeoutMillis: 300,
      })
    );
    try {
      const readiness = await checkPostgresReadiness({ pool: unreachablePool });
      expect(readiness).toEqual({ ready: false, status: 'unavailable' });
    } finally {
      await unreachablePool.end();
    }
  });
});
