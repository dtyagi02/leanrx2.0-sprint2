import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runner } from 'node-pg-migrate';
import pg from 'pg';
import { buildPostgresPoolConfig, buildTestPostgresPoolConfig } from '../../config/postgres.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DEFAULT_MIGRATIONS_DIR = path.resolve(__dirname, '../migrations');
export const DEFAULT_MIGRATIONS_TABLE = 'pgmigrations';

export async function runMigrations({
  direction = 'up',
  count,
  useTestDatabase = false,
  poolConfig,
  migrationsDir = DEFAULT_MIGRATIONS_DIR,
  migrationsTable = DEFAULT_MIGRATIONS_TABLE,
  logger = console,
} = {}) {
  const databaseConfig =
    poolConfig ?? (useTestDatabase ? buildTestPostgresPoolConfig() : buildPostgresPoolConfig());

  return runner({
    databaseUrl: databaseConfig,
    dir: migrationsDir,
    migrationsTable,
    direction,
    ...(count !== undefined ? { count } : {}),
    checkOrder: true,
    singleTransaction: true,
    logger: {
      debug: () => {},
      info: (msg) => logger?.info?.(msg),
      warn: (msg) => logger?.warn?.(msg),
      error: (msg) => logger?.error?.(msg),
    },
  });
}

export async function getMigrationStatus({
  useTestDatabase = false,
  poolConfig,
  migrationsDir = DEFAULT_MIGRATIONS_DIR,
  migrationsTable = DEFAULT_MIGRATIONS_TABLE,
} = {}) {
  const databaseConfig =
    poolConfig ?? (useTestDatabase ? buildTestPostgresPoolConfig() : buildPostgresPoolConfig());
  const entries = await fs.readdir(migrationsDir, { withFileTypes: true });
  const migrationFiles = entries
    .filter((entry) => entry.isFile() && /\.(sql|js|mjs|cjs)$/i.test(entry.name))
    .map((entry) => entry.name.replace(/\.(sql|js|mjs|cjs)$/i, ''))
    .sort();

  const client = new pg.Client(databaseConfig);
  await client.connect();
  try {
    const tableCheck = await client.query('SELECT to_regclass($1) AS table_name', [
      `public.${migrationsTable}`,
    ]);
    let applied = [];
    if (tableCheck.rows[0]?.table_name) {
      const rowsResult = await client.query(
        `SELECT name, run_on FROM "${migrationsTable}" ORDER BY id ASC`
      );
      applied = rowsResult.rows;
    }

    const appliedNames = new Set(applied.map((row) => row.name));
    const pending = migrationFiles.filter((name) => !appliedNames.has(name));

    return {
      database: databaseConfig.database,
      applied,
      pending,
    };
  } finally {
    await client.end();
  }
}

async function main() {
  const args = process.argv.slice(2);
  const command = args.find((arg) => !arg.startsWith('-')) || 'up';
  const useTestDatabase = args.includes('--test');

  if (command === 'status') {
    const status = await getMigrationStatus({ useTestDatabase });
    console.log(`[pg-migrate] Database: ${status.database}`);
    console.log(`[pg-migrate] Applied (${status.applied.length}):`, status.applied.map((m) => m.name));
    console.log(`[pg-migrate] Pending (${status.pending.length}):`, status.pending);
    return;
  }

  if (command === 'up' || command === 'down') {
    const count = command === 'down' ? 1 : undefined;
    const executed = await runMigrations({ direction: command, count, useTestDatabase });
    console.log(
      `[pg-migrate] ${command} complete (${executed.length} migration${executed.length === 1 ? '' : 's'})`
    );
    return;
  }

  throw new Error(`Unsupported migration command "${command}". Expected: up | down | status`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main().catch((err) => {
    console.error(`[pg-migrate] Failed: ${err?.message || 'unknown error'}`);
    process.exit(1);
  });
}
