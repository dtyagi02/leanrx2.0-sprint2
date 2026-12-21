import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import pg from 'pg';
import { connectDatabase, disconnectDatabase } from '../../config/database.js';
import { env } from '../../config/env.js';
import { buildPostgresPoolConfig, buildTestPostgresPoolConfig } from '../../config/postgres.js';
import { ROLES } from '../../modules/identity/identity.constants.js';
import { identityRepository } from '../../modules/identity/identity.repository.js';
import { isValidObjectId } from '../../utils/objectId.js';
import { withPgTransaction } from '../../utils/postgresTransaction.js';
import { isValidUuid } from '../../utils/uuid.js';

const { Pool } = pg;

const VALID_ROLES = new Set(Object.values(ROLES));

/**
 * Validates and normalizes raw MongoDB `users` collection documents before
 * writing anything to PostgreSQL. Any malformed record or duplicate username
 * aborts the migration cleanly instead of silently skipping rows.
 */
export function validateSourceUsers(rawDocs) {
  const validRecords = [];
  const invalidRecords = [];
  const seenUsernames = new Map();
  const duplicateUsernames = [];

  for (const doc of rawDocs) {
    const legacyMongoId = doc?._id == null ? '' : String(doc._id);
    const rawUsername = typeof doc?.username === 'string' ? doc.username : '';
    const username = rawUsername.trim().toLowerCase();
    const name = typeof doc?.name === 'string' ? doc.name.trim().slice(0, 100) : '';
    const passwordHash = typeof doc?.passwordHash === 'string' ? doc.passwordHash : '';
    const role = doc?.role;
    const blocked = Boolean(doc?.blocked ?? false);
    const tokenVersion = doc?.tokenVersion === undefined ? 0 : Number(doc.tokenVersion);
    const createdAt = doc?.createdAt ? new Date(doc.createdAt) : new Date();
    const updatedAt = doc?.updatedAt ? new Date(doc.updatedAt) : createdAt;

    const reasons = [];
    if (!isValidObjectId(legacyMongoId)) {
      reasons.push('invalid or missing _id');
    }
    if (username.length < 3 || username.length > 30) {
      reasons.push('username must be between 3 and 30 non-whitespace characters');
    }
    if (!passwordHash) {
      reasons.push('missing passwordHash');
    }
    if (!VALID_ROLES.has(role)) {
      reasons.push(`invalid role "${String(role)}"`);
    }
    if (!Number.isInteger(tokenVersion) || tokenVersion < 0) {
      reasons.push('tokenVersion must be a non-negative integer');
    }
    if (Number.isNaN(createdAt.getTime()) || Number.isNaN(updatedAt.getTime())) {
      reasons.push('invalid timestamp');
    }

    if (reasons.length > 0) {
      invalidRecords.push({
        legacyMongoId: legacyMongoId || null,
        username: username || null,
        reasons,
      });
      continue;
    }

    if (seenUsernames.has(username)) {
      duplicateUsernames.push({
        username,
        firstLegacyMongoId: seenUsernames.get(username),
        conflictingLegacyMongoId: legacyMongoId,
      });
      continue;
    }

    seenUsernames.set(username, legacyMongoId);
    validRecords.push({
      legacyMongoId,
      username,
      name,
      passwordHash,
      role,
      blocked,
      tokenVersion,
      createdAt,
      updatedAt,
    });
  }

  return { validRecords, invalidRecords, duplicateUsernames };
}

/**
 * Verifies post-backfill consistency between every source MongoDB user
 * record and its migrated PostgreSQL row without leaking password hashes.
 */
export async function verifyMigratedUsers(sourceRecords, { executor }) {
  const mismatches = [];

  for (const src of sourceRecords) {
    const pgUser = await identityRepository.findByLegacyMongoId(src.legacyMongoId, {
      includePasswordHash: true,
      executor,
    });

    if (!pgUser) {
      mismatches.push({
        legacyMongoId: src.legacyMongoId,
        username: src.username,
        reason: 'Missing target row in PostgreSQL users table',
      });
      continue;
    }

    const fieldErrors = [];
    if (!isValidUuid(pgUser.id)) fieldErrors.push('invalid PostgreSQL UUID');
    if (pgUser.legacyMongoId !== src.legacyMongoId) fieldErrors.push('legacyMongoId mismatch');
    if (pgUser.username !== src.username) fieldErrors.push('username mismatch');
    if (pgUser.passwordHash !== src.passwordHash) fieldErrors.push('passwordHash mismatch');
    if (pgUser.role !== src.role) fieldErrors.push('role mismatch');
    if (pgUser.blocked !== src.blocked) fieldErrors.push('blocked mismatch');
    if (pgUser.tokenVersion !== src.tokenVersion) fieldErrors.push('tokenVersion mismatch');

    if (fieldErrors.length > 0) {
      mismatches.push({
        legacyMongoId: src.legacyMongoId,
        username: src.username,
        reason: fieldErrors.join(', '),
      });
    }
  }

  return {
    verified: mismatches.length === 0,
    checkedCount: sourceRecords.length,
    mismatches,
  };
}

/**
 * Repeatable MongoDB -> PostgreSQL user backfill script.
 * Never deletes source MongoDB user documents and never silently skips bad rows.
 */
export async function migrateUsers({
  mongoDb = mongoose.connection.db,
  pool,
  logger = console,
} = {}) {
  if (!mongoDb) {
    throw new Error('MongoDB database connection is required to backfill users');
  }
  if (!pool) {
    throw new Error('PostgreSQL pool is required to backfill users');
  }

  const rawDocs = await mongoDb.collection('users').find({}).sort({ createdAt: 1, _id: 1 }).toArray();
  const sourceCount = rawDocs.length;
  const destinationCountBefore = await identityRepository.countAllUsers({ executor: pool });

  const { validRecords, invalidRecords, duplicateUsernames } = validateSourceUsers(rawDocs);

  if (invalidRecords.length > 0 || duplicateUsernames.length > 0) {
    const err = new Error(
      `User migration aborted: ${invalidRecords.length} invalid record(s) and ${duplicateUsernames.length} duplicate username(s) detected`
    );
    err.report = {
      sourceCount,
      destinationCountBefore,
      invalidRecords,
      duplicateUsernames,
    };
    throw err;
  }

  let insertedCount = 0;
  let skippedExistingCount = 0;

  await withPgTransaction(
    async (client) => {
      for (const record of validRecords) {
        const res = await identityRepository.insertBackfilledUser(record, { executor: client });
        if (res.status === 'inserted') {
          insertedCount += 1;
        } else {
          skippedExistingCount += 1;
        }
      }

      const verification = await verifyMigratedUsers(validRecords, { executor: client });
      if (!verification.verified) {
        const err = new Error(
          `Post-backfill verification failed for ${verification.mismatches.length} user(s)`
        );
        err.report = {
          sourceCount,
          destinationCountBefore,
          mismatches: verification.mismatches,
        };
        throw err;
      }
    },
    { pool }
  );

  const destinationCountAfter = await identityRepository.countAllUsers({ executor: pool });
  const verification = await verifyMigratedUsers(validRecords, { executor: pool });

  const summary = {
    sourceCount,
    destinationCountBefore,
    destinationCountAfter,
    insertedCount,
    skippedExistingCount,
    verifiedCount: verification.checkedCount,
    verified: verification.verified,
  };

  logger?.info?.('[migrateUsers] Summary:', summary);
  return summary;
}

async function runCli() {
  const args = process.argv.slice(2);
  const useTestDatabase = args.includes('--test');
  const poolConfig = useTestDatabase ? buildTestPostgresPoolConfig() : buildPostgresPoolConfig();
  const mongoUri = useTestDatabase
    ? process.env.MONGO_TEST_URI || env.MONGO_URI
    : env.MONGO_URI;

  const pool = new Pool(poolConfig);
  try {
    await connectDatabase(mongoUri, { requireTransactions: false });
    await migrateUsers({
      mongoDb: mongoose.connection.db,
      pool,
      logger: console,
    });
  } finally {
    await pool.end().catch(() => {});
    await disconnectDatabase().catch(() => {});
  }
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  runCli().catch((err) => {
    console.error('[migrateUsers] Failed:', err.message);
    if (err.report) {
      console.error('[migrateUsers] Details:', JSON.stringify(err.report));
    }
    process.exit(1);
  });
}
