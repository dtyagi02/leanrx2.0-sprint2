import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { checkPostgresReadiness, closePgPool } from '../src/config/postgres.js';
import { ROLES } from '../src/modules/identity/identity.constants.js';
import { clearPgUsers } from './helpers/pgIdentityTestHelper.js';

describe('Phase 5C: Full Runtime Operation With PostgreSQL Only', () => {
  let app;

  beforeAll(async () => {
    app = createApp();
  });

  beforeEach(async () => {
    await clearPgUsers();
  });

  afterAll(async () => {
    await closePgPool();
  });

  it('starts and completes full auth, curriculum, enrollment, progress, quiz, GraphQL workspace, and admin flows on PostgreSQL', async () => {
    expect(await checkPostgresReadiness()).toEqual({ ready: true, status: 'connected' });

    const runtimeEnv = loadEnv({ NODE_ENV: 'test' });
    expect(runtimeEnv.PGDATABASE).toBeTruthy();
    expect('MONGO_URI' in runtimeEnv).toBe(false);
    expect('REQUIRE_TRANSACTIONS' in runtimeEnv).toBe(false);

    // 1. Health & readiness rely solely on PostgreSQL
    const healthRes = await request(app).get('/api/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body).toEqual({
      status: 'ok',
      service: 'LearnX API',
      database: 'connected',
    });

    const readyRes = await request(app).get('/api/health/ready');
    expect(readyRes.status).toBe(200);
    expect(readyRes.body).toEqual({
      status: 'ready',
      service: 'LearnX API',
      databases: { postgres: 'connected' },
    });

    // 2. Register & login (PostgreSQL identity)
    const adminReg = await request(app).post('/api/auth/register').send({
      name: 'NoMongo Admin',
      username: 'nomongo_admin',
      password: 'Password123!',
    });
    expect(adminReg.status).toBe(201);

    // Promote admin directly via PostgreSQL repository for setup
    const { identityRepository } = await import('../src/modules/identity/identity.repository.js');
    const adminRow = await identityRepository.findByLegacyMongoId(adminReg.body.id);
    await identityRepository.updateUserById(adminRow.id, { role: ROLES.ADMIN });

    const adminAgent = request.agent(app);
    expect(
      (await adminAgent.post('/api/auth/login').send({ username: 'nomongo_admin', password: 'Password123!' })).status
    ).toBe(200);

    const studentAgent = request.agent(app);
    expect(
      (
        await studentAgent.post('/api/auth/register').send({
          name: 'NoMongo Student',
          username: 'nomongo_stud',
          password: 'Password123!',
        })
      ).status
    ).toBe(201);
    expect(
      (await studentAgent.post('/api/auth/login').send({ username: 'nomongo_stud', password: 'Password123!' })).status
    ).toBe(200);

    // 3. Create curriculum & load subjects, topics, resources, enrollments
    const sub = (await adminAgent.post('/api/subjects').send({ name: 'PostgreSQL Only' })).body;
    const topic = (await adminAgent.post('/api/topics').send({ subjectId: sub.id, name: 'MVCC', order: 1 })).body;
    const resource = (
      await adminAgent.post('/api/resources').send({
        topicId: topic.id,
        title: 'MVCC Docs',
        url: 'https://learnx.test/mvcc',
      })
    ).body;
    const question = (
      await adminAgent.post('/api/questions').send({
        subjectId: sub.id,
        topicId: topic.id,
        question: 'Which isolation prevents dirty reads?',
        options: ['READ COMMITTED', 'READ UNCOMMITTED', 'NONE', 'RANDOM'],
        correctAnswer: 0,
        explanation: 'PostgreSQL READ COMMITTED avoids dirty reads.',
      })
    ).body;

    expect((await studentAgent.post('/api/enrollments').send({ subjectId: sub.id })).status).toBe(201);
    expect((await studentAgent.get('/api/subjects')).status).toBe(200);
    expect((await studentAgent.get(`/api/topics?subjectId=${sub.id}`)).status).toBe(200);
    expect((await studentAgent.get(`/api/resources?topicId=${topic.id}`)).status).toBe(200);
    expect((await studentAgent.get('/api/enrollments/me')).status).toBe(200);

    // 4. Progress & quiz submission + history retrieval
    expect((await studentAgent.post(`/api/progress/resources/${resource.id}/complete`)).status).toBe(200);

    const attemptRes = await studentAgent.post('/api/quiz-attempts').send({
      subjectId: sub.id,
      topicId: topic.id,
      quizType: 'TOPIC',
      questionResults: [{ questionId: question.id, selectedAnswer: 0 }],
    });
    expect(attemptRes.status).toBe(201);
    expect(attemptRes.body.score).toBe(100);
    expect(attemptRes.body.questionResults[0].question).toBe('Which isolation prevents dirty reads?');

    const historyRes = await studentAgent.get('/api/quiz-attempts');
    expect(historyRes.status).toBe(200);
    expect(historyRes.body).toHaveLength(1);

    // 5. GraphQL studentWorkspace
    const gqlRes = await studentAgent.post('/api/graphql').send({
      query: `{
        studentWorkspace {
          subjects { id name }
          enrollments { id status }
          topics { id name }
          resources { id title }
          progress { topicId completed completedResourceIds }
          attempts { id score questionResults { questionId question } }
          analytics { enrollmentStats { completedSubjects } quizStats { totalQuizzesAttempted } }
        }
      }`,
    });
    expect(gqlRes.status).toBe(200);
    expect(gqlRes.body.errors).toBeUndefined();
    expect(gqlRes.body.data.studentWorkspace.enrollments[0].status).toBe('COMPLETED');
    expect(gqlRes.body.data.studentWorkspace.attempts[0].questionResults[0].question).toBe(
      'Which isolation prevents dirty reads?'
    );

    // 6. Admin analytics & oversight
    const adminStudents = await adminAgent.get('/api/admin/students');
    expect(adminStudents.status).toBe(200);
    expect(adminStudents.body).toHaveLength(1);
    const adminReports = await adminAgent.get('/api/admin/reports');
    expect(adminReports.status).toBe(200);
    expect(adminReports.body.summary.totalAttempts).toBe(1);
  });

  it('contains zero mongoose/mongodb packages or legacy runtime model files', () => {
    const testsDir = path.dirname(fileURLToPath(import.meta.url));
    const apiRoot = path.resolve(testsDir, '..');
    const pkg = JSON.parse(fs.readFileSync(path.join(apiRoot, 'package.json'), 'utf8'));
    const lock = JSON.parse(fs.readFileSync(path.join(apiRoot, 'package-lock.json'), 'utf8'));

    expect(pkg.dependencies?.mongoose).toBeUndefined();
    expect(pkg.dependencies?.mongodb).toBeUndefined();
    expect(lock.packages?.['node_modules/mongoose']).toBeUndefined();
    expect(lock.packages?.['node_modules/mongodb']).toBeUndefined();
    expect(fs.existsSync(path.join(apiRoot, 'src/config/database.js'))).toBe(false);

    const walk = (dir) =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name);
        return entry.isDirectory() ? walk(full) : [full];
      });
    const srcFiles = walk(path.join(apiRoot, 'src'));
    expect(srcFiles.filter((f) => f.endsWith('.model.js'))).toEqual([]);
  });
});
