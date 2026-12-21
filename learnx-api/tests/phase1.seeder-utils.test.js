import bcrypt from 'bcryptjs';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { loadEnv } from '../src/config/env.js';
import { closePgPool } from '../src/config/postgres.js';
import { ROLES } from '../src/modules/identity/identity.constants.js';
import { identityRepository } from '../src/modules/identity/identity.repository.js';
import { seedDemoAccounts } from '../src/seed/adminSeeder.js';
import { assertObjectId, isValidObjectId } from '../src/utils/objectId.js';
import { allocateTransitionalMongoId } from '../src/utils/pgRepositoryUtils.js';
import {
  clearPgUsers,
  createPgUser,
  findPgUserByUsername,
} from './helpers/pgIdentityTestHelper.js';

describe('Phase 1: Seeder, Env Config, and ObjectId Helpers', () => {
  beforeEach(async () => {
    await clearPgUsers();
  });

  afterAll(async () => {
    await closePgPool();
  });

  describe('seedDemoAccounts', () => {
    it('does nothing when disabled', async () => {
      const result = await seedDemoAccounts({ enabled: false });
      expect(result).toEqual({ skipped: true, created: [] });
      expect(await identityRepository.countAllUsers()).toBe(0);
    });

    it('creates demo admin and student when enabled and DB has no accounts', async () => {
      const result = await seedDemoAccounts({ enabled: true });
      expect(result).toEqual({ skipped: false, created: ['admin', 'student'] });

      const admin = await findPgUserByUsername('admin', { includePasswordHash: true });
      const student = await findPgUserByUsername('student', { includePasswordHash: true });

      expect(admin?.role).toBe(ROLES.ADMIN);
      expect(student?.role).toBe(ROLES.STUDENT);
      expect(await bcrypt.compare('Admin@123', admin.passwordHash)).toBe(true);
      expect(await bcrypt.compare('Student@123', student.passwordHash)).toBe(true);
    });

    it('never overwrites existing account passwords or roles on subsequent startups', async () => {
      const customAdminHash = await bcrypt.hash('CustomAdminPass!99', 10);
      await createPgUser({
        username: 'admin',
        name: 'Real Admin',
        passwordHash: customAdminHash,
        role: ROLES.ADMIN,
      });

      const result = await seedDemoAccounts({ enabled: true });
      expect(result).toEqual({ skipped: false, created: ['student'] });

      const adminAfter = await findPgUserByUsername('admin', { includePasswordHash: true });
      expect(adminAfter.passwordHash).toBe(customAdminHash);
      expect(await bcrypt.compare('CustomAdminPass!99', adminAfter.passwordHash)).toBe(true);
      expect(await bcrypt.compare('Admin@123', adminAfter.passwordHash)).toBe(false);
    });
  });

  describe('loadEnv', () => {
    it('enables demo seeding only in development by default', () => {
      expect(loadEnv({ NODE_ENV: 'development', SEED_DEMO_ACCOUNTS: undefined }).shouldSeedDemoAccounts).toBe(true);
      expect(loadEnv({ NODE_ENV: 'test', SEED_DEMO_ACCOUNTS: undefined }).shouldSeedDemoAccounts).toBe(false);
      expect(
        loadEnv({
          NODE_ENV: 'production',
          JWT_SECRET: 'super-strong-production-secret-123456',
          SEED_DEMO_ACCOUNTS: undefined,
        }).shouldSeedDemoAccounts
      ).toBe(false);
    });

    it('allows explicit SEED_DEMO_ACCOUNTS=true override', () => {
      const loaded = loadEnv({
        NODE_ENV: 'production',
        JWT_SECRET: 'super-strong-production-secret-123456',
        SEED_DEMO_ACCOUNTS: 'true',
      });
      expect(loaded.shouldSeedDemoAccounts).toBe(true);
    });

    it('rejects default JWT_SECRET in production', () => {
      expect(() =>
        loadEnv({
          NODE_ENV: 'production',
          JWT_SECRET: 'dev-learnx-jwt-secret-change-in-production-32chars',
        })
      ).toThrow(/JWT_SECRET/);
    });
  });

  describe('ObjectId helpers', () => {
    it('validates 24-hex compatibility ObjectId strings strictly', () => {
      const valid = allocateTransitionalMongoId();
      expect(isValidObjectId(valid)).toBe(true);
      expect(assertObjectId(valid)).toBe(valid);

      expect(isValidObjectId('42')).toBe(false);
      expect(isValidObjectId('not-an-object-id')).toBe(false);
      expect(() => assertObjectId('42', 'subjectId')).toThrow(/Invalid subjectId/);
    });
  });
});
