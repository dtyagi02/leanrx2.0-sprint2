import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import {
  assertTestDatabaseName,
  buildPostgresPoolConfig,
  buildTestPostgresPoolConfig,
  checkPostgresReadiness,
  closePgPool,
  getPgPool,
} from '../src/config/postgres.js';
import { isValidObjectId } from '../src/utils/objectId.js';
import { withPgTransaction } from '../src/utils/postgresTransaction.js';
import { assertUuid, isValidUuid } from '../src/utils/uuid.js';
import { DEFAULT_MIGRATIONS_DIR } from '../src/database/scripts/migrate.js';

describe('Phase 1: PostgreSQL Infrastructure Unit Tests', () => {
  afterEach(async () => {
    vi.restoreAllMocks();
    await closePgPool();
  });

  describe('UUID validation utility (strictly separate from ObjectId)', () => {
    it('accepts valid RFC UUIDs and rejects MongoDB ObjectIds', () => {
      const generated = crypto.randomUUID();
      expect(isValidUuid(generated)).toBe(true);
      expect(isValidUuid(generated.toUpperCase())).toBe(true);
      expect(isValidUuid('550e8400-e29b-41d4-a716-446655440000')).toBe(true);
      expect(assertUuid(generated, 'userId')).toBe(generated);

      // Must reject MongoDB ObjectIds (strictly separate validators)
      const mongoObjectId = '65f1a2b3c4d5e6f7a8b9c0d1';
      expect(isValidObjectId(mongoObjectId)).toBe(true);
      expect(isValidUuid(mongoObjectId)).toBe(false);
      expect(isValidObjectId(generated)).toBe(false);
    });

    it('rejects empty, null, undefined, whitespace, and malformed UUID strings', () => {
      const valid = '550e8400-e29b-41d4-a716-446655440000';
      const invalidValues = [
        '',
        '   ',
        null,
        undefined,
        12345,
        {},
        ` ${valid}`,
        `${valid} `,
        '550e8400-e29b-41d4-a716-44665544000', // too short
        '550e8400-e29b-41d4-a716-4466554400000', // too long
        '550e8400-e29b-01d4-a716-446655440000', // invalid version 0
        '550e8400-e29b-41d4-0716-446655440000', // invalid variant 0
        'not-a-uuid-at-all',
      ];

      for (const value of invalidValues) {
        expect(isValidUuid(value)).toBe(false);
        expect(() => assertUuid(value, 'targetId')).toThrow(/Invalid targetId: must be a valid UUID/);
      }
    });
  });

  describe('PostgreSQL configuration & test database isolation', () => {
    it('builds valid Pool configuration and validates required fields without leaking passwords', () => {
      const config = buildPostgresPoolConfig({
        host: '127.0.0.1',
        port: 5432,
        database: 'learnx',
        user: 'postgres',
        password: 'super-secret-value',
        max: 12,
        idleTimeoutMillis: 15000,
        connectionTimeoutMillis: 3000,
      });

      expect(config).toMatchObject({
        host: '127.0.0.1',
        port: 5432,
        database: 'learnx',
        user: 'postgres',
        max: 12,
        idleTimeoutMillis: 15000,
        connectionTimeoutMillis: 3000,
      });

      expect(() =>
        buildPostgresPoolConfig({ host: '', password: 'super-secret-value' })
      ).toThrow(/PGHOST is required/);
      expect(() => buildPostgresPoolConfig({ port: 99999 })).toThrow(/PGPORT/);
      expect(() => buildPostgresPoolConfig({ database: '' })).toThrow(/PGDATABASE is required/);
      expect(() => buildPostgresPoolConfig({ user: '' })).toThrow(/PGUSER is required/);
      expect(() => buildPostgresPoolConfig({ password: null })).toThrow(/PGPASSWORD must be a string/);
      expect(() => buildPostgresPoolConfig({ password: 12345 })).toThrow(/PGPASSWORD must be a string/);
    });

    it('enforces test database isolation so tests can never run against learnx', () => {
      expect(assertTestDatabaseName('learnx_test', 'learnx')).toBe('learnx_test');
      expect(buildTestPostgresPoolConfig().database).toBe('learnx_test');
      expect(() => assertTestDatabaseName('learnx', 'learnx')).toThrow(
        /Refusing to run PostgreSQL tests against development database/
      );
      expect(() => buildTestPostgresPoolConfig({ database: 'learnx' })).toThrow(
        /Refusing to run PostgreSQL tests against development database/
      );
    });

    it('reuses singleton pool and drains cleanly on closePgPool', async () => {
      const first = getPgPool();
      const second = getPgPool();
      expect(second).toBe(first);

      const endSpy = vi.spyOn(first, 'end').mockResolvedValue();
      await closePgPool();
      expect(endSpy).toHaveBeenCalledTimes(1);

      const third = getPgPool();
      expect(third).not.toBe(first);
    });

    it('contains baseline infrastructure-only SQL migration without business tables and protects learnx on test migrations', async () => {
      const migrationPath = path.join(DEFAULT_MIGRATIONS_DIR, '0001_initial_infrastructure.sql');
      const sql = fs.readFileSync(migrationPath, 'utf8');
      expect(sql).toMatch(/--\s*Up Migration/i);
      expect(sql).toMatch(/--\s*Down Migration/i);
      expect(sql).toMatch(/CREATE EXTENSION IF NOT EXISTS pgcrypto/i);
      expect(sql).not.toMatch(/CREATE TABLE/i);

      expect(() =>
        buildTestPostgresPoolConfig({ database: 'learnx' })
      ).toThrow(/Refusing to run PostgreSQL tests against development database/);
    });
  });

  describe('withPgTransaction helper', () => {
    it('acquires client, commits on success, and releases client', async () => {
      const client = {
        query: vi.fn().mockResolvedValue({ rows: [] }),
        release: vi.fn(),
      };
      const pool = { connect: vi.fn().mockResolvedValue(client) };

      const output = await withPgTransaction(
        async (txClient) => {
          await txClient.query('SELECT 1');
          return { ok: true };
        },
        { pool }
      );

      expect(output).toEqual({ ok: true });
      expect(pool.connect).toHaveBeenCalledTimes(1);
      expect(client.query.mock.calls.map((c) => c[0])).toEqual(['BEGIN', 'SELECT 1', 'COMMIT']);
      expect(client.release).toHaveBeenCalledTimes(1);
    });

    it('rolls back on callback error, preserves original error, and releases client', async () => {
      const client = {
        query: vi.fn().mockResolvedValue({ rows: [] }),
        release: vi.fn(),
      };
      const pool = { connect: vi.fn().mockResolvedValue(client) };
      const failure = new Error('Constraint violation');

      await expect(
        withPgTransaction(
          async () => {
            throw failure;
          },
          { pool }
        )
      ).rejects.toBe(failure);

      expect(client.query.mock.calls.map((c) => c[0])).toEqual(['BEGIN', 'ROLLBACK']);
      expect(client.release).toHaveBeenCalledTimes(1);
    });

    it('preserves original error even when ROLLBACK fails and still releases client', async () => {
      const originalError = new Error('Primary SQL failure');
      const rollbackError = new Error('Connection lost during rollback');

      const client = {
        query: vi.fn(async (sql) => {
          if (sql === 'ROLLBACK') throw rollbackError;
          return { rows: [] };
        }),
        release: vi.fn(),
      };
      const pool = { connect: vi.fn().mockResolvedValue(client) };

      let caught;
      try {
        await withPgTransaction(
          async () => {
            throw originalError;
          },
          { pool }
        );
      } catch (err) {
        caught = err;
      }

      expect(caught).toBe(originalError);
      expect(caught.rollbackError).toBe(rollbackError);
      expect(client.release).toHaveBeenCalledTimes(1);
    });

    it('rejects non-function callbacks before touching the pool', async () => {
      const pool = { connect: vi.fn() };
      await expect(withPgTransaction(null, { pool })).rejects.toThrow(TypeError);
      expect(pool.connect).not.toHaveBeenCalled();
    });
  });

  describe('Health & PostgreSQL readiness endpoints', () => {
    let app;

    beforeAll(() => {
      app = createApp();
    });

    it('reports PostgreSQL unavailable safely on /api/health/ready and /api/health without MongoDB', async () => {
      const pool = getPgPool();
      vi.spyOn(pool, 'query').mockRejectedValueOnce(new Error('ECONNREFUSED secret://hidden'));

      const readiness = await checkPostgresReadiness({ pool });
      expect(readiness).toEqual({ ready: false, status: 'unavailable' });

      vi.spyOn(pool, 'query').mockRejectedValueOnce(new Error('ECONNREFUSED'));
      const readyRes = await request(app).get('/api/health/ready');
      expect(readyRes.status).toBe(503);
      expect(readyRes.body).toEqual({
        status: 'not_ready',
        service: 'LearnX API',
        databases: {
          postgres: 'unavailable',
        },
      });

      vi.spyOn(pool, 'query').mockRejectedValueOnce(new Error('ECONNREFUSED'));
      const downHealthRes = await request(app).get('/api/health');
      expect(downHealthRes.status).toBe(200);
      expect(downHealthRes.body).toEqual({
        status: 'ok',
        service: 'LearnX API',
        database: 'disconnected',
      });
    });

    it('reports connected (200) on /api/health and ready (200) on /api/health/ready when PostgreSQL responds to SELECT 1', async () => {
      const pool = getPgPool();
      vi.spyOn(pool, 'query').mockResolvedValueOnce({ rows: [{ '?column?': 1 }] });
      const healthRes = await request(app).get('/api/health');
      expect(healthRes.status).toBe(200);
      expect(healthRes.body).toEqual({
        status: 'ok',
        service: 'LearnX API',
        database: 'connected',
      });

      const querySpy = vi.spyOn(pool, 'query').mockResolvedValueOnce({ rows: [{ '?column?': 1 }] });
      const readyRes = await request(app).get('/api/health/ready');
      expect(querySpy).toHaveBeenCalledWith('SELECT 1');
      expect(readyRes.status).toBe(200);
      expect(readyRes.body).toEqual({
        status: 'ready',
        service: 'LearnX API',
        databases: {
          postgres: 'connected',
        },
      });
    });
  });
});
