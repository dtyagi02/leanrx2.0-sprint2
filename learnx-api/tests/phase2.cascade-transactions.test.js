import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { closePgPool } from '../src/config/postgres.js';
import { ROLES } from '../src/modules/identity/identity.constants.js';
import { questionRepository } from '../src/modules/questions/question.repository.js';
import { resourceRepository } from '../src/modules/resources/resource.repository.js';
import { subjectRepository } from '../src/modules/subjects/subject.repository.js';
import { topicRepository } from '../src/modules/topics/topic.repository.js';
import { createAuthenticatedAgent } from './helpers/authTestHelper.js';
import { clearPgUsers } from './helpers/pgIdentityTestHelper.js';

async function seedTwoSubjectsGraph(adminAgent) {
  const subA = (await adminAgent.post('/api/subjects').send({ name: 'Subject A' })).body;
  const subB = (await adminAgent.post('/api/subjects').send({ name: 'Subject B' })).body;

  const topicA1 = (await adminAgent.post('/api/topics').send({ subjectId: subA.id, name: 'A1', order: 1 })).body;
  const topicA2 = (await adminAgent.post('/api/topics').send({ subjectId: subA.id, name: 'A2', order: 2 })).body;
  const topicB1 = (await adminAgent.post('/api/topics').send({ subjectId: subB.id, name: 'B1', order: 1 })).body;

  await adminAgent.post('/api/questions').send({
    subjectId: subA.id,
    topicId: topicA1.id,
    question: 'Q A1',
    options: ['1', '2', '3', '4'],
    correctAnswer: 0,
  });
  await adminAgent.post('/api/questions').send({
    subjectId: subA.id,
    topicId: topicA2.id,
    question: 'Q A2',
    options: ['1', '2', '3', '4'],
    correctAnswer: 1,
  });
  await adminAgent.post('/api/questions').send({
    subjectId: subB.id,
    topicId: topicB1.id,
    question: 'Q B1',
    options: ['1', '2', '3', '4'],
    correctAnswer: 2,
  });

  await adminAgent.post('/api/resources').send({
    topicId: topicA1.id,
    title: 'R A1',
    type: 'Article',
    url: 'https://example.com/a1',
  });
  await adminAgent.post('/api/resources').send({
    topicId: topicA2.id,
    title: 'R A2',
    type: 'Video',
    url: 'https://example.com/a2',
  });
  await adminAgent.post('/api/resources').send({
    topicId: topicB1.id,
    title: 'R B1',
    type: 'PDF',
    url: 'https://example.com/b1',
  });

  return { subA, subB, topicA1, topicA2, topicB1 };
}

describe('Phase 2: Atomic Cascading Deletion in PostgreSQL', () => {
  let app;
  let adminAgent;

  beforeAll(() => {
    app = createApp();
  });

  beforeEach(async () => {
    await clearPgUsers();

    ({ agent: adminAgent } = await createAuthenticatedAgent(app, {
      username: 'tx_admin',
      role: ROLES.ADMIN,
    }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await closePgPool();
  });

  it('atomically deletes a Subject and all child Topics, Questions, and Resources while leaving unrelated records intact', async () => {
    const { subA, subB, topicB1 } = await seedTwoSubjectsGraph(adminAgent);

    const delRes = await adminAgent.delete(`/api/subjects/${subA.id}`);
    expect(delRes.status).toBe(204);

    expect(await subjectRepository.countAll()).toBe(1);
    expect(await subjectRepository.findByLegacyMongoId(subB.id)).not.toBeNull();
    expect(await topicRepository.countAll()).toBe(1);
    expect(await topicRepository.findByLegacyMongoId(topicB1.id)).not.toBeNull();
    const pgSubB = await subjectRepository.findByLegacyMongoId(subB.id);
    expect(await questionRepository.countAll()).toBe(1);
    expect(await questionRepository.list({ enrolledSubjectIds: [pgSubB.id] })).toHaveLength(1);
    expect(await resourceRepository.countAll()).toBe(1);
    const pgTopicB1 = await topicRepository.findByLegacyMongoId(topicB1.id);
    expect(await resourceRepository.list({ topicId: pgTopicB1.id })).toHaveLength(1);
  });

  it('atomically deletes a Topic and its Questions and Resources while leaving sibling Topics untouched', async () => {
    const { subA, topicA1, topicA2, topicB1 } = await seedTwoSubjectsGraph(adminAgent);

    const delRes = await adminAgent.delete(`/api/topics/${topicA1.id}`);
    expect(delRes.status).toBe(204);

    expect(await subjectRepository.findByLegacyMongoId(subA.id)).not.toBeNull();
    expect(await topicRepository.findByLegacyMongoId(topicA1.id)).toBeNull();
    const pgTopicA2 = await topicRepository.findByLegacyMongoId(topicA2.id);
    expect(pgTopicA2).not.toBeNull();
    expect(await topicRepository.findByLegacyMongoId(topicB1.id)).not.toBeNull();
    expect(await questionRepository.countAll()).toBe(2);
    expect(await questionRepository.countByTopicId(pgTopicA2.id)).toBe(1);
    expect(await resourceRepository.countAll()).toBe(2);
    expect(await resourceRepository.list({ topicId: pgTopicA2.id })).toHaveLength(1);
  });

  it('rolls back Subject cascade completely inside PostgreSQL transaction when a mid-cascade failure occurs', async () => {
    const { subA } = await seedTwoSubjectsGraph(adminAgent);

    vi.spyOn(subjectRepository, 'deleteById').mockRejectedValueOnce(
      new Error('Simulated mid-transaction failure')
    );

    const delRes = await adminAgent.delete(`/api/subjects/${subA.id}`);
    expect(delRes.status).toBe(500);

    expect(await subjectRepository.countAll()).toBe(2);
    expect(await topicRepository.countAll()).toBe(3);
    expect(await questionRepository.countAll()).toBe(3);
    expect(await resourceRepository.countAll()).toBe(3);
  });

  it('rolls back Topic cascade completely inside PostgreSQL transaction when a mid-cascade failure occurs', async () => {
    const { topicA1 } = await seedTwoSubjectsGraph(adminAgent);

    vi.spyOn(topicRepository, 'deleteById').mockRejectedValueOnce(
      new Error('Simulated topic delete failure')
    );

    const delRes = await adminAgent.delete(`/api/topics/${topicA1.id}`);
    expect(delRes.status).toBe(500);

    const pgTopicA1 = await topicRepository.findByLegacyMongoId(topicA1.id);
    expect(pgTopicA1).not.toBeNull();
    expect(await questionRepository.countByTopicId(pgTopicA1.id)).toBe(1);
    expect(await resourceRepository.list({ topicId: pgTopicA1.id })).toHaveLength(1);
  });
});

describe('Phase 2: PostgreSQL Curriculum Cascade Safety Without MongoDB', () => {
  let app;
  let adminAgent;

  beforeAll(() => {
    app = createApp();
  });

  beforeEach(async () => {
    await clearPgUsers();

    ({ agent: adminAgent } = await createAuthenticatedAgent(app, {
      username: 'standalone_admin',
      role: ROLES.ADMIN,
    }));
  });

  afterAll(async () => {
    await closePgPool();
  });

  it('commits PostgreSQL curriculum cascades atomically without any MongoDB connection', async () => {
    const { subA, topicA1 } = await seedTwoSubjectsGraph(adminAgent);

    const topicDel = await adminAgent.delete(`/api/topics/${topicA1.id}`);
    expect(topicDel.status).toBe(204);

    const subjectDel = await adminAgent.delete(`/api/subjects/${subA.id}`);
    expect(subjectDel.status).toBe(204);

    expect(await subjectRepository.countAll()).toBe(1);
    expect(await topicRepository.countAll()).toBe(1);
    expect(await questionRepository.countAll()).toBe(1);
    expect(await resourceRepository.countAll()).toBe(1);
  });
});
