import { getPgPool } from '../config/postgres.js';

/**
 * Executes an async callback inside a PostgreSQL transaction (`BEGIN`/`COMMIT`),
 * rolling back on failure, preserving the original error if `ROLLBACK` also
 * fails, and always releasing the acquired pool client in `finally`.
 */
export async function withPgTransaction(work, { pool } = {}) {
  if (typeof work !== 'function') {
    throw new TypeError('withPgTransaction requires a callback function');
  }

  const targetPool = pool ?? getPgPool();
  const client = await targetPool.connect();

  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      if (err && typeof err === 'object') {
        err.rollbackError = rollbackErr;
      }
    }
    throw err;
  } finally {
    client.release();
  }
}
