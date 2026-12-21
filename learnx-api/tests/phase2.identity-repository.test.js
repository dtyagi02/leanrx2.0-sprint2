import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { closePgPool, getPgPool } from '../src/config/postgres.js';
import { ROLES } from '../src/modules/identity/identity.constants.js';
import { identityRepository } from '../src/modules/identity/identity.repository.js';
import { withPgTransaction } from '../src/utils/postgresTransaction.js';
import { isValidUuid } from '../src/utils/uuid.js';
import { clearPgUsers, ensurePgIdentityTestSchema } from './helpers/pgIdentityTestHelper.js';

describe('Phase 2: PostgreSQL Identity Repository Integration Tests (learnx_test)', () => {
  beforeAll(async () => {
    await ensurePgIdentityTestSchema();
  });

  beforeEach(async () => {
    await clearPgUsers();
  });

  afterAll(async () => {
    await closePgPool();
  });

  it('creates users with UUID primary keys, enforces separate UUID/ObjectId validators, and supports lookups', async () => {
    const legacyMongoId = '65f1a2b3c4d5e6f7a8b9c0d1';
    const created = await identityRepository.createUser({
      username: '  Repo_User ',
      name: 'Repository Tester',
      passwordHash: '$2a$10$samplehashvalue000000000000000000000000000000000000',
      role: ROLES.STUDENT,
      legacyMongoId,
    });

    expect(isValidUuid(created.id)).toBe(true);
    expect(created.legacyMongoId).toBe(legacyMongoId);
    expect(created.username).toBe('repo_user');
    expect(created.passwordHash).toBeUndefined();
    expect(created.tokenVersion).toBe(0);
    expect(created.blocked).toBe(false);

    const byUuid = await identityRepository.findById(created.id);
    expect(byUuid?.id).toBe(created.id);

    const byUsername = await identityRepository.findByUsername('REPO_USER', {
      includePasswordHash: true,
    });
    expect(byUsername?.passwordHash).toBe(
      '$2a$10$samplehashvalue000000000000000000000000000000000000'
    );

    const byLegacy = await identityRepository.findByLegacyMongoId(legacyMongoId);
    expect(byLegacy?.id).toBe(created.id);

    // Separate validators: reject ObjectId in findById and UUID in findByLegacyMongoId
    await expect(identityRepository.findById(legacyMongoId)).rejects.toThrow(/valid UUID/);
    await expect(identityRepository.findByLegacyMongoId(created.id)).rejects.toThrow(
      /valid ObjectId/
    );

    // Missing records return null cleanly
    expect(
      await identityRepository.findById('550e8400-e29b-41d4-a716-446655440000')
    ).toBeNull();
    expect(await identityRepository.findByUsername('nonexistent_user')).toBeNull();
  });

  it('rejects duplicate case-insensitive usernames and duplicate legacyMongoId values with 409', async () => {
    await identityRepository.createUser({
      username: 'unique_person',
      name: 'First',
      passwordHash: 'hash1',
      legacyMongoId: '65f1a2b3c4d5e6f7a8b9c0d2',
    });

    await expect(
      identityRepository.createUser({
        username: 'UNIQUE_PERSON',
        name: 'Duplicate',
        passwordHash: 'hash2',
        legacyMongoId: '65f1a2b3c4d5e6f7a8b9c0d3',
      })
    ).rejects.toThrow(/username already exists/);

    await expect(
      identityRepository.createUser({
        username: 'other_person',
        name: 'Duplicate Legacy',
        passwordHash: 'hash2',
        legacyMongoId: '65f1a2b3c4d5e6f7a8b9c0d2',
      })
    ).rejects.toThrow(/legacy MongoDB ID already exists/);
  });

  it('updates user fields, increments tokenVersion, blocks users atomically, and respects withPgTransaction rollbacks', async () => {
    const created = await identityRepository.createUser({
      username: 'tx_user',
      name: 'Original Name',
      passwordHash: 'hash_val',
      legacyMongoId: '65f1a2b3c4d5e6f7a8b9c0d4',
    });

    const updated = await identityRepository.updateUserById(created.id, {
      name: 'Updated Name',
      role: ROLES.ADMIN,
    });
    expect(updated.name).toBe('Updated Name');
    expect(updated.role).toBe(ROLES.ADMIN);

    const incremented = await identityRepository.incrementTokenVersionById(created.id);
    expect(incremented.tokenVersion).toBe(1);

    const blocked = await identityRepository.setBlockedStatusByLegacyMongoId(
      created.legacyMongoId,
      true
    );
    expect(blocked.blocked).toBe(true);
    expect(blocked.tokenVersion).toBe(2);

    // Transactional rollback preserves database consistency
    const pool = getPgPool();
    await expect(
      withPgTransaction(
        async (client) => {
          await identityRepository.createUser(
            {
              username: 'rolled_back_user',
              name: 'Ghost',
              passwordHash: 'hash_ghost',
            },
            { executor: client }
          );
          throw new Error('Force rollback');
        },
        { pool }
      )
    ).rejects.toThrow('Force rollback');

    expect(await identityRepository.findByUsername('rolled_back_user')).toBeNull();
  });
});
