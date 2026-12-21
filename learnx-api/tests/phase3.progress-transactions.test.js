import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { closePgPool } from '../src/config/postgres.js';
import { ROLES } from '../src/modules/identity/identity.constants.js';
import { ENROLLMENT_STATUSES } from '../src/modules/enrollments/enrollment.constants.js';
import { enrollmentRepository } from '../src/modules/enrollments/enrollment.repository.js';
import { progressRepository } from '../src/modules/progress/progress.repository.js';
import { recordTopicQuizOutcome } from '../src/modules/progress/progress.service.js';
import { subjectRepository } from '../src/modules/subjects/subject.repository.js';
import { allocateTransitionalMongoId } from '../src/utils/pgRepositoryUtils.js';
import { createAuthenticatedAgent } from './helpers/authTestHelper.js';
import { clearPgUsers } from './helpers/pgIdentityTestHelper.js';

async function setupCurriculum(adminAgent) {
  const subject = (await adminAgent.post('/api/subjects').send({ name: 'Java Core' })).body;
  const otherSubject = (await adminAgent.post('/api/subjects').send({ name: 'Python Core' })).body;

  // Topic 1: 2 resources, 0 quiz questions
  const t1 = (await adminAgent.post('/api/topics').send({ subjectId: subject.id, name: 'Basics', order: 1 })).body;
  const r1a = (await adminAgent.post('/api/resources').send({ topicId: t1.id, title: 'Doc 1', url: 'https://example.com/1' })).body;
  const r1b = (await adminAgent.post('/api/resources').send({ topicId: t1.id, title: 'Doc 2', url: 'https://example.com/2' })).body;

  // Topic 2: 1 resource, 1 quiz question
  const t2 = (await adminAgent.post('/api/topics').send({ subjectId: subject.id, name: 'OOP', order: 2 })).body;
  const r2a = (await adminAgent.post('/api/resources').send({ topicId: t2.id, title: 'OOP Guide', url: 'https://example.com/3' })).body;
  await adminAgent.post('/api/questions').send({
    subjectId: subject.id,
    topicId: t2.id,
    question: 'What is encapsulation?',
    options: ['Bundling', 'Looping', 'Branching', 'Sorting'],
    correctAnswer: 0,
  });

  // Topic 3: 0 resources, 0 quiz questions
  const t3 = (await adminAgent.post('/api/topics').send({ subjectId: subject.id, name: 'Summary', order: 3 })).body;

  // Other subject topic & resource
  const otherTopic = (await adminAgent.post('/api/topics').send({ subjectId: otherSubject.id, name: 'Py Intro', order: 1 })).body;
  const otherRes = (await adminAgent.post('/api/resources').send({ topicId: otherTopic.id, title: 'Py Doc', url: 'https://example.com/py' })).body;

  return { subject, otherSubject, t1, r1a, r1b, t2, r2a, t3, otherTopic, otherRes };
}

describe('Phase 3: Resource/Topic/Subject Progress & Transactional Consistency (PostgreSQL)', () => {
  let app;
  let adminAgent;
  let studentAAgent;
  let studentAUser;
  let studentBAgent;

  beforeAll(() => {
    app = createApp();
  });

  beforeEach(async () => {
    await clearPgUsers();

    ({ agent: adminAgent } = await createAuthenticatedAgent(app, {
      username: 'p3_tx_admin',
      role: ROLES.ADMIN,
    }));
    ({ agent: studentAAgent, user: studentAUser } = await createAuthenticatedAgent(app, {
      username: 'p3_student_a',
      role: ROLES.STUDENT,
    }));
    ({ agent: studentBAgent } = await createAuthenticatedAgent(app, {
      username: 'p3_student_b',
      role: ROLES.STUDENT,
    }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await closePgPool();
  });

  describe('Resource completion & access control', () => {
    it('completes resources idempotently, updates lastAccessedAt, transitions ENROLLED -> IN_PROGRESS, and enforces isolation', async () => {
      const { subject, t1, r1a, otherRes } = await setupCurriculum(adminAgent);

      // Non-enrolled student cannot complete a resource
      expect((await studentAAgent.post(`/api/progress/resources/${r1a.id}/complete`)).status).toBe(403);
      // ADMIN cannot mutate student progress
      expect((await adminAgent.post(`/api/progress/resources/${r1a.id}/complete`)).status).toBe(403);
      // Invalid & nonexistent Resource IDs
      expect((await studentAAgent.post('/api/progress/resources/invalid-id/complete')).status).toBe(400);
      expect((await studentAAgent.post(`/api/progress/resources/${allocateTransitionalMongoId()}/complete`)).status).toBe(404);

      const enrollment = (await studentAAgent.post('/api/enrollments').send({ subjectId: subject.id })).body;
      expect(enrollment.status).toBe(ENROLLMENT_STATUSES.ENROLLED);

      // Resource from unenrolled other subject rejected
      expect((await studentAAgent.post(`/api/progress/resources/${otherRes.id}/complete`)).status).toBe(403);

      // Complete r1a (1 of 2 resources in t1)
      const firstComplete = await studentAAgent.post(`/api/progress/resources/${r1a.id}/complete`);
      expect(firstComplete.status).toBe(200);
      expect(firstComplete.body.topicProgress.completedResourcesCount).toBe(1);
      expect(firstComplete.body.topicProgress.totalResourcesCount).toBe(2);
      expect(firstComplete.body.topicProgress.completed).toBe(false);
      expect(firstComplete.body.topicProgress.lastAccessedAt).toBeTruthy();
      expect(firstComplete.body.subjectProgress).toMatchObject({
        status: ENROLLMENT_STATUSES.IN_PROGRESS,
        completedTopicsCount: 0,
        totalTopicsCount: 3,
        progressPercent: 0,
      });

      // Duplicate completion is idempotent (no duplicate resource IDs)
      const secondComplete = await studentAAgent.post(`/api/progress/resources/${r1a.id}/complete`);
      expect(secondComplete.status).toBe(200);
      expect(secondComplete.body.topicProgress.completedResourceIds).toEqual([r1a.id]);
      expect(secondComplete.body.topicProgress.completedResourcesCount).toBe(1);
      expect(secondComplete.body.topicProgress.completed).toBe(false);

      // Student B has zero progress and cannot access Student A's enrollment progress
      expect((await studentBAgent.get(`/api/progress/enrollments/${enrollment.id}`)).status).toBe(403);
      const bProgress = await studentBAgent.get('/api/progress');
      expect(bProgress.status).toBe(200);
      expect(bProgress.body.enrollments).toEqual([]);
      expect(bProgress.body.completedTopicIds).toEqual([]);

      // Student A's progress view shows t1 with 1/2 resources completed
      const aSubjectProg = await studentAAgent.get(`/api/progress/subjects/${subject.id}`);
      expect(aSubjectProg.status).toBe(200);
      const t1Entry = aSubjectProg.body.topics.find((t) => t.topicId === t1.id);
      expect(t1Entry.completedResourceIds).toEqual([r1a.id]);
      expect(t1Entry.completed).toBe(false);
    });
  });

  describe('Topic completion, 60% Quiz Threshold & Subject Progress Transitions', () => {
    it('enforces resource + quiz threshold rules, calculates percentages accurately, and transitions to COMPLETED only when all topics are done', async () => {
      const { subject, t1, r1a, r1b, t2, r2a, t3 } = await setupCurriculum(adminAgent);
      const enrollRes = await studentAAgent.post('/api/enrollments').send({ subjectId: subject.id });
      const enrollmentId = enrollRes.body.id;

      // 1. Cannot complete t1 before all its resources are completed
      await studentAAgent.post(`/api/progress/resources/${r1a.id}/complete`);
      const prematureT1 = await studentAAgent.post(`/api/progress/topics/${t1.id}/complete`);
      expect(prematureT1.status).toBe(400);
      expect(prematureT1.body.message).toMatch(/resources must be completed/i);

      // Complete second resource r1b -> t1 still not auto-completed just from resource completion, now eligible
      await studentAAgent.post(`/api/progress/resources/${r1b.id}/complete`);
      const afterAllRes = await studentAAgent.get(`/api/progress/subjects/${subject.id}`);
      expect(afterAllRes.body.topics.find((t) => t.topicId === t1.id).completed).toBe(false);
      expect(afterAllRes.body.topics.find((t) => t.topicId === t1.id).canComplete).toBe(true);

      // 2. t1 has 0 quiz questions -> completes after all resources are completed
      const completeT1 = await studentAAgent.post(`/api/progress/topics/${t1.id}/complete`);
      expect(completeT1.status).toBe(200);
      expect(completeT1.body.topicProgress.completed).toBe(true);
      expect(completeT1.body.subjectProgress).toMatchObject({
        completedTopicsCount: 1,
        totalTopicsCount: 3,
        progressPercent: 33,
        status: ENROLLMENT_STATUSES.IN_PROGRESS,
      });

      // 3. t2 has 1 resource AND 1 quiz question:
      // Even if client sends { completed: true } in body after completing resource, server rejects without passing quiz >= 60%
      await studentAAgent.post(`/api/progress/resources/${r2a.id}/complete`);
      const failT2NoQuiz = await studentAAgent
        .post(`/api/progress/topics/${t2.id}/complete`)
        .send({ completed: true });
      expect(failT2NoQuiz.status).toBe(400);
      expect(failT2NoQuiz.body.message).toMatch(/60%/);

      // Simulate Phase 4 integration hook with failing score 59% -> STILL cannot complete
      await recordTopicQuizOutcome({
        studentId: studentAUser.id,
        subjectId: subject.id,
        topicId: t2.id,
        score: 59,
      });
      const failT2LowScore = await studentAAgent.post(`/api/progress/topics/${t2.id}/complete`);
      expect(failT2LowScore.status).toBe(400);

      // Simulate Phase 4 integration hook with exact threshold 60% -> topic t2 becomes complete
      const passOutcome = await recordTopicQuizOutcome({
        studentId: studentAUser.id,
        subjectId: subject.id,
        topicId: t2.id,
        score: 60,
      });
      expect(passOutcome).toMatchObject({
        completedTopicsCount: 2,
        totalTopicsCount: 3,
        progressPercent: 67,
        status: ENROLLMENT_STATUSES.IN_PROGRESS,
      });

      // 4. Complete final topic t3 (0 resources, 0 questions) -> enrollment reaches 100% and COMPLETED
      const completeT3 = await studentAAgent.post(`/api/progress/topics/${t3.id}/complete`);
      expect(completeT3.status).toBe(200);
      expect(completeT3.body.subjectProgress).toMatchObject({
        completedTopicsCount: 3,
        totalTopicsCount: 3,
        progressPercent: 100,
        status: ENROLLMENT_STATUSES.COMPLETED,
      });
      const firstCompletedAt = completeT3.body.subjectProgress.completedAt;
      expect(firstCompletedAt).toBeTruthy();

      // Repeated completion preserves original completedAt and consistent state
      const repeatT3 = await studentAAgent.post(`/api/progress/topics/${t3.id}/complete`);
      expect(repeatT3.status).toBe(200);
      expect(repeatT3.body.subjectProgress.completedAt).toBe(firstCompletedAt);
      expect(repeatT3.body.subjectProgress.progressPercent).toBe(100);

      // Verify GET /api/progress/enrollments/:enrollmentId and GET /api/progress
      const byEnroll = await studentAAgent.get(`/api/progress/enrollments/${enrollmentId}`);
      expect(byEnroll.status).toBe(200);
      expect(byEnroll.body.completedTopicIds).toHaveLength(3);
      expect(byEnroll.body.status).toBe(ENROLLMENT_STATUSES.COMPLETED);

      const allProg = await studentAAgent.get('/api/progress');
      expect(allProg.status).toBe(200);
      expect(allProg.body.enrollments).toHaveLength(1);
      expect(allProg.body.completedTopicIds).toHaveLength(3);
    });

    it('never marks a zero-topic Subject as COMPLETED', async () => {
      const emptySubject = (await adminAgent.post('/api/subjects').send({ name: 'Empty Subject' })).body;
      const enrollment = (await studentAAgent.post('/api/enrollments').send({ subjectId: emptySubject.id })).body;

      expect(enrollment.status).toBe(ENROLLMENT_STATUSES.ENROLLED);
      expect(enrollment.progressPercent).toBe(0);

      const progRes = await studentAAgent.get(`/api/progress/subjects/${emptySubject.id}`);
      expect(progRes.status).toBe(200);
      expect(progRes.body).toMatchObject({
        status: ENROLLMENT_STATUSES.ENROLLED,
        progressPercent: 0,
        totalTopicsCount: 0,
        completedTopicsCount: 0,
        completedAt: null,
      });
    });
  });

  describe('Transactional Rollback for Multi-Document Progress Updates', () => {
    it('rolls back LessonProgress write if Enrollment status save fails mid-transaction during resource completion', async () => {
      const { subject, r1a } = await setupCurriculum(adminAgent);
      await studentAAgent.post('/api/enrollments').send({ subjectId: subject.id });

      // enrollmentRepository.updateStatusById is invoked AFTER progress.save inside the transaction
      vi.spyOn(enrollmentRepository, 'updateStatusById').mockRejectedValueOnce(
        new Error('Simulated Enrollment update failure')
      );

      const res = await studentAAgent.post(`/api/progress/resources/${r1a.id}/complete`);
      expect(res.status).toBe(500);

      // LessonProgress must NOT be committed and Enrollment must remain ENROLLED
      expect(await progressRepository.countAll()).toBe(0);
      const pgSubject = await subjectRepository.findByLegacyMongoId(subject.id);
      const enrollment = await enrollmentRepository.findByStudentAndSubject(
        studentAUser.pgId,
        pgSubject.id
      );
      expect(enrollment.status).toBe(ENROLLMENT_STATUSES.ENROLLED);
    });

    it('rolls back Topic completion if Enrollment status save fails mid-transaction during topic completion', async () => {
      const { subject, t3 } = await setupCurriculum(adminAgent);
      await studentAAgent.post('/api/enrollments').send({ subjectId: subject.id });

      vi.spyOn(enrollmentRepository, 'updateStatusById').mockRejectedValueOnce(
        new Error('Simulated Enrollment completion failure')
      );

      const res = await studentAAgent.post(`/api/progress/topics/${t3.id}/complete`);
      expect(res.status).toBe(500);

      expect(await progressRepository.countAll({ completedOnly: true })).toBe(0);
      const pgSubject = await subjectRepository.findByLegacyMongoId(subject.id);
      const enrollment = await enrollmentRepository.findByStudentAndSubject(
        studentAUser.pgId,
        pgSubject.id
      );
      expect(enrollment.status).toBe(ENROLLMENT_STATUSES.ENROLLED);
      expect(enrollment.completedAt).toBeNull();
    });
  });
});

describe('Phase 3 -> Phase 4: PostgreSQL Progress Atomicity & Concurrency Without MongoDB', () => {
  let app;
  let adminAgent;
  let studentAgent;

  beforeAll(() => {
    app = createApp();
  });

  beforeEach(async () => {
    await clearPgUsers();

    ({ agent: adminAgent } = await createAuthenticatedAgent(app, {
      username: 'p3_standalone_admin',
      role: ROLES.ADMIN,
    }));
    ({ agent: studentAgent } = await createAuthenticatedAgent(app, {
      username: 'p3_standalone_student',
      role: ROLES.STUDENT,
    }));
  });

  afterAll(async () => {
    await closePgPool();
  });

  it('executes progress transactions in PostgreSQL without MongoDB and prevents lost updates under concurrent completions', async () => {
    const sub = (await adminAgent.post('/api/subjects').send({ name: 'Concurrent Sub' })).body;
    const topic = (await adminAgent.post('/api/topics').send({ subjectId: sub.id, name: 'Concurrent Topic' })).body;
    const r1 = (
      await adminAgent.post('/api/resources').send({
        topicId: topic.id,
        title: 'Concurrent Res 1',
        url: 'https://example.com/c1',
      })
    ).body;
    const r2 = (
      await adminAgent.post('/api/resources').send({
        topicId: topic.id,
        title: 'Concurrent Res 2',
        url: 'https://example.com/c2',
      })
    ).body;

    await studentAgent.post('/api/enrollments').send({ subjectId: sub.id });

    const [res1, res2] = await Promise.all([
      studentAgent.post(`/api/progress/resources/${r1.id}/complete`),
      studentAgent.post(`/api/progress/resources/${r2.id}/complete`),
    ]);

    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);

    const subjectProgress = await studentAgent.get(`/api/progress/subjects/${sub.id}`);
    expect(subjectProgress.status).toBe(200);
    expect(subjectProgress.body.status).toBe(ENROLLMENT_STATUSES.IN_PROGRESS);
    expect(subjectProgress.body.topics[0].completed).toBe(false);
    expect(new Set(subjectProgress.body.topics[0].completedResourceIds)).toEqual(new Set([r1.id, r2.id]));

    const completeRes = await studentAgent.post(`/api/progress/topics/${topic.id}/complete`);
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.subjectProgress.status).toBe(ENROLLMENT_STATUSES.COMPLETED);
    expect(completeRes.body.topicProgress.completed).toBe(true);
  });
});
