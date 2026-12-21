import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import { env } from '../src/config/env.js';
import { closePgPool, getPgPool } from '../src/config/postgres.js';
import { migrateUsers } from '../src/database/scripts/migrateUsers.js';
import { ROLES, User } from '../src/modules/auth/user.model.js';
import { identityRepository } from '../src/modules/identity/identity.repository.js';
import { isValidUuid } from '../src/utils/uuid.js';
import { createPgEnrollment, createPgSubject } from './helpers/pgCurriculumTestHelper.js';
import { clearPgUsers, ensurePgIdentityTestSchema } from './helpers/pgIdentityTestHelper.js';

const TEST_DB_URI =
  process.env.MONGO_TEST_URI || 'mongodb://127.0.0.1:27017/learnx_test_phase2_identity_mig';

describe('Phase 2: MongoDB -> PostgreSQL User Migration & Cross-Domain Compatibility', () => {
  let app;

  beforeAll(async () => {
    await connectDatabase(TEST_DB_URI, { requireTransactions: false });
    await ensurePgIdentityTestSchema();
    app = createApp();
  });

  beforeEach(async () => {
    await Promise.all([
      clearPgUsers(),
      User.deleteMany({}),
    ]);
  });

  afterAll(async () => {
    if (mongoose.connection.readyState === 1 && mongoose.connection.db) {
      await mongoose.connection.db.dropDatabase();
    }
    await disconnectDatabase();
    await closePgPool();
  });

  it('backfills MongoDB users into PostgreSQL safely, supports repeatable runs, and preserves legacy hashes/roles/status/tokenVersion', async () => {
    const aliceHash = await bcrypt.hash('AlicePass!123', 10);
    const adminHash = await bcrypt.hash('AdminPass!123', 10);

    const mongoAlice = await User.create({
      username: 'legacy_alice',
      name: 'Legacy Alice',
      passwordHash: aliceHash,
      role: ROLES.STUDENT,
      blocked: false,
      tokenVersion: 4,
    });
    const mongoBlocked = await User.create({
      username: 'legacy_blocked',
      name: 'Blocked User',
      passwordHash: await bcrypt.hash('Blocked!123', 10),
      role: ROLES.STUDENT,
      blocked: true,
      tokenVersion: 2,
    });
    const mongoAdmin = await User.create({
      username: 'legacy_admin',
      name: 'Legacy Admin',
      passwordHash: adminHash,
      role: ROLES.ADMIN,
      blocked: false,
      tokenVersion: 1,
    });

    const pool = getPgPool();
    const firstRun = await migrateUsers({
      mongoDb: mongoose.connection.db,
      pool,
      logger: null,
    });

    expect(firstRun).toEqual({
      sourceCount: 3,
      destinationCountBefore: 0,
      destinationCountAfter: 3,
      insertedCount: 3,
      skippedExistingCount: 0,
      verifiedCount: 3,
      verified: true,
    });

    // Source MongoDB users must remain intact (never deleted during backfill)
    expect(await User.countDocuments()).toBe(3);

    const pgAlice = await identityRepository.findByLegacyMongoId(mongoAlice.id, {
      includePasswordHash: true,
    });
    expect(isValidUuid(pgAlice.id)).toBe(true);
    expect(pgAlice.passwordHash).toBe(aliceHash);
    expect(pgAlice.tokenVersion).toBe(4);
    expect(pgAlice.role).toBe(ROLES.STUDENT);

    const pgBlocked = await identityRepository.findByLegacyMongoId(mongoBlocked.id);
    expect(pgBlocked.blocked).toBe(true);
    expect(pgBlocked.tokenVersion).toBe(2);

    const pgAdmin = await identityRepository.findByLegacyMongoId(mongoAdmin.id);
    expect(pgAdmin.role).toBe(ROLES.ADMIN);

    // Repeat execution is idempotent and inserts zero duplicates
    const secondRun = await migrateUsers({
      mongoDb: mongoose.connection.db,
      pool,
      logger: null,
    });
    expect(secondRun).toEqual({
      sourceCount: 3,
      destinationCountBefore: 3,
      destinationCountAfter: 3,
      insertedCount: 0,
      skippedExistingCount: 3,
      verifiedCount: 3,
      verified: true,
    });
  });

  it('aborts migration cleanly without partial writes when duplicate usernames or malformed records exist', async () => {
    await mongoose.connection.db.collection('users').insertMany([
      {
        username: 'valid_user',
        name: 'Valid',
        passwordHash: 'hash_ok',
        role: 'STUDENT',
        blocked: false,
        tokenVersion: 0,
      },
      {
        username: 'bad_user',
        name: 'Bad Missing Hash',
        passwordHash: '',
        role: 'INVALID_ROLE',
        blocked: false,
        tokenVersion: -1,
      },
    ]);

    await expect(
      migrateUsers({ mongoDb: mongoose.connection.db, pool: getPgPool(), logger: null })
    ).rejects.toThrow(/User migration aborted/);

    expect(await identityRepository.countAllUsers()).toBe(0);
  });

  it('preserves pre-cutover JWT cookies and allows MongoDB enrollments for both backfilled and newly registered PostgreSQL users', async () => {
    const aliceHash = await bcrypt.hash('AlicePass!123', 10);
    const mongoAlice = await User.create({
      username: 'pre_cutover_alice',
      name: 'Pre Cutover Alice',
      passwordHash: aliceHash,
      role: ROLES.STUDENT,
      blocked: false,
      tokenVersion: 3,
    });
    const subject = await createPgSubject({
      name: 'PostgreSQL Compatibility Course',
      description: 'Cross-database integration verification',
      difficulty: 'Beginner',
    });
    // Existing pre-cutover enrollment mapped to backfilled student + PostgreSQL subject
    await migrateUsers({ mongoDb: mongoose.connection.db, pool: getPgPool(), logger: null });
    await createPgEnrollment({ studentId: mongoAlice.id, subjectId: subject.id });

    // Pre-cutover cookie (only ObjectId sub, no pgUserId claim) still authenticates and sees enrollment
    const preCutoverJwt = jwt.sign(
      { sub: mongoAlice.id, role: ROLES.STUDENT, tokenVersion: 3 },
      env.JWT_SECRET,
      { expiresIn: '1h' }
    );
    const preCutoverMe = await request(app)
      .get('/api/auth/me')
      .set('Cookie', `${env.COOKIE_NAME}=${preCutoverJwt}`);
    expect(preCutoverMe.status).toBe(200);
    expect(preCutoverMe.body.id).toBe(mongoAlice.id);

    const existingEnrollments = await request(app)
      .get('/api/enrollments/me')
      .set('Cookie', `${env.COOKIE_NAME}=${preCutoverJwt}`);
    expect(existingEnrollments.status).toBe(200);
    expect(existingEnrollments.body).toHaveLength(1);
    expect(existingEnrollments.body[0].subjectId).toBe(subject.id);

    // Newly registered user lives solely in PostgreSQL (0 new Mongo users written) and can enroll in MongoDB subjects
    const agent = request.agent(app);
    const regRes = await agent.post('/api/auth/register').send({
      name: 'New PG Student',
      username: 'new_pg_student',
      password: 'Password123!',
    });
    expect(regRes.status).toBe(201);
    expect(await User.countDocuments({ username: 'new_pg_student' })).toBe(0);

    const loginRes = await agent.post('/api/auth/login').send({
      username: 'new_pg_student',
      password: 'Password123!',
    });
    expect(loginRes.status).toBe(200);

    const enrollRes = await agent.post('/api/enrollments').send({ subjectId: subject.id });
    expect(enrollRes.status).toBe(201);
    expect(enrollRes.body.studentId).toBe(regRes.body.id);
  });
});
