import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { closePgPool } from '../src/config/postgres.js';
import { ROLES } from '../src/modules/identity/identity.constants.js';
import { ENROLLMENT_STATUSES } from '../src/modules/enrollments/enrollment.constants.js';
import { enrollmentRepository } from '../src/modules/enrollments/enrollment.repository.js';
import { progressRepository } from '../src/modules/progress/progress.repository.js';
import { questionRepository } from '../src/modules/questions/question.repository.js';
import { quizAttemptRepository } from '../src/modules/quizzes/quizAttempt.repository.js';
import { resourceRepository } from '../src/modules/resources/resource.repository.js';
import { subjectRepository } from '../src/modules/subjects/subject.repository.js';
import { topicRepository } from '../src/modules/topics/topic.repository.js';
import { createAuthenticatedAgent } from './helpers/authTestHelper.js';
import { clearPgUsers } from './helpers/pgIdentityTestHelper.js';

describe('Phase 4 Hardening: Topic/Subject Cascades, Metrics Semantics, Grading Edge Cases & Rollbacks', () => {
  let app;
  let adminAgent;

  beforeAll(() => {
    app = createApp();
  });

  beforeEach(async () => {
    await clearPgUsers();

    ({ agent: adminAgent } = await createAuthenticatedAgent(app, {
      username: 'hardening_admin',
      role: ROLES.ADMIN,
    }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await closePgPool();
  });

  describe('1. Topic & Subject Cascade Deletion Consistency', () => {
    it('deletes Topic Questions/Resources/LessonProgress, recalculates Enrollment, and preserves QuizAttempts as immutable snapshots without ghost analytics', async () => {
      const { agent: studentAgent, user: studentUser } = await createAuthenticatedAgent(app, {
        username: 'topic_del_student',
        role: ROLES.STUDENT,
      });

      const subA = (await adminAgent.post('/api/subjects').send({ name: 'Java' })).body;
      const subB = (await adminAgent.post('/api/subjects').send({ name: 'Python' })).body;

      const t1 = (await adminAgent.post('/api/topics').send({ subjectId: subA.id, name: 'Basics', order: 1 })).body;
      const t2 = (await adminAgent.post('/api/topics').send({ subjectId: subA.id, name: 'OOP', order: 2 })).body;
      const tB = (await adminAgent.post('/api/topics').send({ subjectId: subB.id, name: 'Py Syntax', order: 1 })).body;

      const r1 = (await adminAgent.post('/api/resources').send({ topicId: t1.id, title: 'R1', url: 'https://example.com/r1' })).body;
      const r2 = (await adminAgent.post('/api/resources').send({ topicId: t2.id, title: 'R2', url: 'https://example.com/r2' })).body;

      const q1 = (
        await adminAgent.post('/api/questions').send({
          subjectId: subA.id,
          topicId: t1.id,
          question: 'Q1',
          options: ['A', 'B', 'C', 'D'],
          correctAnswer: 0,
        })
      ).body;
      const q2 = (
        await adminAgent.post('/api/questions').send({
          subjectId: subA.id,
          topicId: t2.id,
          question: 'Q2',
          options: ['A', 'B', 'C', 'D'],
          correctAnswer: 1,
        })
      ).body;
      const qB = (
        await adminAgent.post('/api/questions').send({
          subjectId: subB.id,
          topicId: tB.id,
          question: 'QB',
          options: ['A', 'B', 'C', 'D'],
          correctAnswer: 2,
        })
      ).body;

      await studentAgent.post('/api/enrollments').send({ subjectId: subA.id });
      await studentAgent.post('/api/enrollments').send({ subjectId: subB.id });

      // Student completes t2 fully (not t1), and takes TOPIC quiz on t1 + SUBJECT quiz on subA + TOPIC quiz on tB
      await studentAgent.post(`/api/progress/resources/${r1.id}/complete`);
      await studentAgent.post(`/api/progress/resources/${r2.id}/complete`);
      await studentAgent.post('/api/quiz-attempts').send({
        subjectId: subA.id,
        topicId: t1.id,
        quizType: 'TOPIC',
        questionResults: [{ questionId: q1.id, selectedAnswer: 1 }], // 0% -> t1 incomplete
      });
      await studentAgent.post('/api/quiz-attempts').send({
        subjectId: subA.id,
        topicId: null,
        quizType: 'SUBJECT',
        questionResults: [
          { questionId: q1.id, selectedAnswer: 1 }, // 0% -> t1 stays incomplete
          { questionId: q2.id, selectedAnswer: 1 }, // 100% -> t2 auto-completed
        ],
      });
      await studentAgent.post('/api/quiz-attempts').send({
        subjectId: subB.id,
        topicId: tB.id,
        quizType: 'TOPIC',
        questionResults: [{ questionId: qB.id, selectedAnswer: 2 }],
      });

      // Before deleting t1: subA is IN_PROGRESS (1/2 topics completed = 50%)
      expect((await studentAgent.get(`/api/progress/subjects/${subA.id}`)).body.status).toBe(ENROLLMENT_STATUSES.IN_PROGRESS);

      // Delete t1
      const pgT1 = await topicRepository.findByLegacyMongoId(t1.id);
      const delTopic = await adminAgent.delete(`/api/topics/${t1.id}`);
      expect(delTopic.status).toBe(204);

      // Zero orphaned Question, Resource, or LessonProgress records for t1
      const pgT1BeforeOrNull = await topicRepository.findByLegacyMongoId(t1.id);
      expect(pgT1BeforeOrNull).toBeNull();
      expect(await progressRepository.countAll({ topicId: pgT1.id })).toBe(0);

      // Unrelated t2 and tB records remain untouched
      expect(await topicRepository.countAll()).toBe(2);
      const pgT2 = await topicRepository.findByLegacyMongoId(t2.id);
      const pgTB = await topicRepository.findByLegacyMongoId(tB.id);
      expect(await questionRepository.countByTopicId(pgT2.id)).toBe(1);
      expect(await questionRepository.countByTopicId(pgTB.id)).toBe(1);

      // Enrollment recalculated: t2 is the only remaining topic in subA and is completed -> subA transitions to COMPLETED (100%)
      const subAProg = (await studentAgent.get(`/api/progress/subjects/${subA.id}`)).body;
      expect(subAProg.completedTopicsCount).toBe(1);
      expect(subAProg.totalTopicsCount).toBe(1);
      expect(subAProg.progressPercent).toBe(100);
      expect(subAProg.status).toBe(ENROLLMENT_STATUSES.COMPLETED);

      // Historical QuizAttempts are preserved as immutable snapshots and readable without null-populate errors
      const history = await studentAgent.get('/api/quiz-attempts');
      expect(history.status).toBe(200);
      expect(history.body).toHaveLength(3);
      const t1Attempt = history.body.find((a) => a.topicId === t1.id);
      expect(t1Attempt).toBeTruthy();
      expect((await studentAgent.get(`/api/quiz-attempts/${t1Attempt.id}`)).status).toBe(200);

      // Analytics and Admin Reports exclude deleted t1 from active topic mastery/reports while retaining historical attempts
      const analytics = (await studentAgent.get('/api/analytics/me')).body;
      expect(analytics.quizStats.totalQuizzesAttempted).toBe(3);
      expect(analytics.mastery.topics).toHaveLength(2);
      expect(new Set(analytics.mastery.topics.map((t) => t.id))).toEqual(new Set([t2.id, tB.id]));

      const reports = (await adminAgent.get('/api/admin/reports')).body;
      expect(reports.topics).toHaveLength(2);
      expect(new Set(reports.topics.map((t) => t.topicId))).toEqual(new Set([t2.id, tB.id]));
      expect(reports.summary.totalAttempts).toBe(3);

      // Now verify Subject cascade removes Topic, Question, Resource, Enrollment, LessonProgress, AND QuizAttempts for subA
      const pgSubA = await subjectRepository.findByLegacyMongoId(subA.id);
      const pgSubB = await subjectRepository.findByLegacyMongoId(subB.id);
      const delSubA = await adminAgent.delete(`/api/subjects/${subA.id}`);
      expect(delSubA.status).toBe(204);
      expect(await subjectRepository.findByLegacyMongoId(subA.id)).toBeNull();
      expect(await topicRepository.countAll()).toBe(1);
      expect(await questionRepository.countAll()).toBe(1);
      expect(await enrollmentRepository.countAll()).toBe(1);
      expect(await progressRepository.countAll({ subjectId: pgSubA.id })).toBe(0);
      expect(await quizAttemptRepository.countAll({ subjectId: pgSubA.id })).toBe(0);

      // subB remains completely untouched
      expect(await subjectRepository.findByLegacyMongoId(subB.id)).not.toBeNull();
      expect(await quizAttemptRepository.countAll({ subjectId: pgSubB.id })).toBe(1);
      expect(await enrollmentRepository.findByStudentAndSubject(studentUser.pgId, pgSubB.id)).not.toBeNull();
    });

    it('rolls back Topic cascade (including LessonProgress & Enrollment recalculation) if transaction fails mid-way', async () => {
      const { agent: studentAgent } = await createAuthenticatedAgent(app, {
        username: 'topic_rb_student',
        role: ROLES.STUDENT,
      });

      const sub = (await adminAgent.post('/api/subjects').send({ name: 'Rollback Sub' })).body;
      const t1 = (await adminAgent.post('/api/topics').send({ subjectId: sub.id, name: 'T1' })).body;
      const r1 = (await adminAgent.post('/api/resources').send({ topicId: t1.id, title: 'R1', url: 'https://example.com/1' })).body;
      const q1 = (
        await adminAgent.post('/api/questions').send({
          subjectId: sub.id,
          topicId: t1.id,
          question: 'Q1',
          options: ['A', 'B', 'C', 'D'],
          correctAnswer: 0,
        })
      ).body;

      await studentAgent.post('/api/enrollments').send({ subjectId: sub.id });
      await studentAgent.post(`/api/progress/resources/${r1.id}/complete`);
      await studentAgent.post('/api/quiz-attempts').send({
        subjectId: sub.id,
        topicId: t1.id,
        quizType: 'TOPIC',
        questionResults: [{ questionId: q1.id, selectedAnswer: 0 }],
      });

      // Fail on Enrollment recalculation inside deleteTopicCascade PostgreSQL transaction
      vi.spyOn(enrollmentRepository, 'updateStatusById').mockRejectedValueOnce(new Error('Simulated cascade rollback'));

      const res = await adminAgent.delete(`/api/topics/${t1.id}`);
      expect(res.status).toBe(500);

      // All records remain intact in PostgreSQL
      const pgT1 = await topicRepository.findByLegacyMongoId(t1.id);
      expect(pgT1).not.toBeNull();
      expect(await questionRepository.countByTopicId(pgT1.id)).toBe(1);
      expect(await resourceRepository.list({ topicId: pgT1.id })).toHaveLength(1);
      expect(await progressRepository.countAll({ topicId: pgT1.id })).toBe(1);
      expect(await quizAttemptRepository.countAll({ topicId: pgT1.id })).toBe(1);
    });
  });

  describe('2. AdminStudentMetrics Semantics Across 4 Student Lifecycle Profiles', () => {
    it('counts activeStudents strictly as distinct students with QuizAttempts (not merely registered or enrolled)', async () => {
      const sub = (await adminAgent.post('/api/subjects').send({ name: 'Metrics Sub' })).body;
      const tZeroQ = (await adminAgent.post('/api/topics').send({ subjectId: sub.id, name: 'No Quiz Topic', order: 1 })).body;
      const tWithQ = (await adminAgent.post('/api/topics').send({ subjectId: sub.id, name: 'Quiz Topic', order: 2 })).body;
      const q1 = (
        await adminAgent.post('/api/questions').send({
          subjectId: sub.id,
          topicId: tWithQ.id,
          question: 'Q1',
          options: ['A', 'B', 'C', 'D'],
          correctAnswer: 0,
        })
      ).body;
      const q2 = (
        await adminAgent.post('/api/questions').send({
          subjectId: sub.id,
          topicId: tWithQ.id,
          question: 'Q2',
          options: ['A', 'B', 'C', 'D'],
          correctAnswer: 1,
        })
      ).body;

      // Empty metrics
      expect((await adminAgent.get('/api/admin/students/metrics')).body).toEqual({
        activeStudents: 0,
        averageAccuracy: null,
      });

      // 1) Registered, never enrolled
      const { user: s1 } = await createAuthenticatedAgent(app, { username: 'stud_registered_only', role: ROLES.STUDENT });

      // 2) Enrolled & completed a 0-question topic, never attempted a quiz
      const { agent: s2Agent, user: s2 } = await createAuthenticatedAgent(app, { username: 'stud_enrolled_no_quiz', role: ROLES.STUDENT });
      await s2Agent.post('/api/enrollments').send({ subjectId: sub.id });
      await s2Agent.post(`/api/progress/topics/${tZeroQ.id}/complete`);

      // 3) Enrolled, attempted 2 quizzes: 50% (1/2) and 100% (2/2)
      const { agent: s3Agent, user: s3 } = await createAuthenticatedAgent(app, { username: 'stud_two_quizzes', role: ROLES.STUDENT });
      await s3Agent.post('/api/enrollments').send({ subjectId: sub.id });
      await s3Agent.post('/api/quiz-attempts').send({
        subjectId: sub.id,
        topicId: tWithQ.id,
        quizType: 'TOPIC',
        questionResults: [
          { questionId: q1.id, selectedAnswer: 0 },
          { questionId: q2.id, selectedAnswer: 0 },
        ],
      });
      await s3Agent.post('/api/quiz-attempts').send({
        subjectId: sub.id,
        topicId: tWithQ.id,
        quizType: 'TOPIC',
        questionResults: [
          { questionId: q1.id, selectedAnswer: 0 },
          { questionId: q2.id, selectedAnswer: 1 },
        ],
      });

      // 4) Enrolled, completed ALL topics in subject + attempted 1 quiz (0%)
      const { agent: s4Agent, user: s4 } = await createAuthenticatedAgent(app, { username: 'stud_completed_subject', role: ROLES.STUDENT });
      const subZero = (await adminAgent.post('/api/subjects').send({ name: 'Quick Course' })).body;
      const tQuick = (await adminAgent.post('/api/topics').send({ subjectId: subZero.id, name: 'Done', order: 1 })).body;
      await s4Agent.post('/api/enrollments').send({ subjectId: subZero.id });
      await s4Agent.post(`/api/progress/topics/${tQuick.id}/complete`);
      await s4Agent.post('/api/enrollments').send({ subjectId: sub.id });
      await s4Agent.post('/api/quiz-attempts').send({
        subjectId: sub.id,
        topicId: tWithQ.id,
        quizType: 'TOPIC',
        questionResults: [
          { questionId: q1.id, selectedAnswer: 3 },
          { questionId: q2.id, selectedAnswer: 3 },
        ],
      });

      // activeStudents = 2 (s3 + s4 only; s1 and s2 have 0 attempts)
      // averageAccuracy = Math.round((50 + 100 + 0) / 3) = 50
      const metrics = (await adminAgent.get('/api/admin/students/metrics')).body;
      expect(metrics).toEqual({
        activeStudents: 2,
        averageAccuracy: 50,
      });

      const roster = (await adminAgent.get('/api/admin/students')).body;
      expect(roster.find((r) => r.id === s1.id)).toMatchObject({ attempts: 0, accuracy: null });
      expect(roster.find((r) => r.id === s2.id)).toMatchObject({ attempts: 0, accuracy: null });
      expect(roster.find((r) => r.id === s3.id)).toMatchObject({ attempts: 2, accuracy: 75 });
      expect(roster.find((r) => r.id === s4.id)).toMatchObject({ attempts: 1, accuracy: 0 });

      const reports = (await adminAgent.get('/api/admin/reports')).body;
      expect(reports.summary).toEqual({
        totalStudents: 4,
        activeStudents: 2,
        totalAttempts: 3,
        averageAccuracy: 50,
        totalEnrollments: 4,
        completedEnrollments: 1,
      });
    });
  });

  describe('3 & 4. Scoring Edge Cases & Repeated Attempt Progress Integration', () => {
    it('handles 100%, 0%, unanswered (-1/null), Java rounding (1/3=33, 2/3=67, 5/6=83), invalid answers, and best/last score tracking', async () => {
      const { agent: studentAgent } = await createAuthenticatedAgent(app, {
        username: 'edge_student',
        role: ROLES.STUDENT,
      });

      const sub = (await adminAgent.post('/api/subjects').send({ name: 'Rounding Sub' })).body;
      const t1 = (await adminAgent.post('/api/topics').send({ subjectId: sub.id, name: 'T1', order: 1 })).body;
      const r1 = (await adminAgent.post('/api/resources').send({ topicId: t1.id, title: 'R1', url: 'https://example.com/1' })).body;

      const qs = [];
      for (let i = 0; i < 6; i += 1) {
        qs.push(
          (
            await adminAgent.post('/api/questions').send({
              subjectId: sub.id,
              topicId: t1.id,
              question: `Q${i + 1}`,
              options: ['A', 'B', 'C', 'D'],
              correctAnswer: 0,
            })
          ).body
        );
      }

      await studentAgent.post('/api/enrollments').send({ subjectId: sub.id });

      // Invalid selectedAnswer inputs (4, -2, "", "abc", true)
      for (const badAnswer of [4, -2, '', 'abc', true]) {
        const badRes = await studentAgent.post('/api/quiz-attempts').send({
          subjectId: sub.id,
          topicId: t1.id,
          quizType: 'TOPIC',
          questionResults: [{ questionId: qs[0].id, selectedAnswer: badAnswer }],
        });
        expect(badRes.status).toBe(400);
      }

      // 1/3 correct with unanswered null & -1 -> Math.round(100/3) = 33
      const oneOfThree = await studentAgent.post('/api/quiz-attempts').send({
        subjectId: sub.id,
        topicId: t1.id,
        quizType: 'TOPIC',
        questionResults: [
          { questionId: qs[0].id, selectedAnswer: 0 }, // correct
          { questionId: qs[1].id, selectedAnswer: null }, // unanswered -> -1 -> wrong
          { questionId: qs[2].id, selectedAnswer: -1 }, // unanswered -> wrong
        ],
      });
      expect(oneOfThree.status).toBe(201);
      expect(oneOfThree.body).toMatchObject({ score: 33, correctCount: 1, incorrectCount: 2, total: 3 });
      expect(oneOfThree.body.questionResults[1].selectedAnswer).toBe(-1);

      // 5/6 correct -> Math.round(500/6) = 83
      const fiveOfSix = await studentAgent.post('/api/quiz-attempts').send({
        subjectId: sub.id,
        topicId: t1.id,
        quizType: 'TOPIC',
        questionResults: qs.map((q, idx) => ({ questionId: q.id, selectedAnswer: idx < 5 ? 0 : 1 })),
      });
      expect(fiveOfSix.body.score).toBe(83);

      // 0/3 all incorrect -> 0%
      const allWrong = await studentAgent.post('/api/quiz-attempts').send({
        subjectId: sub.id,
        topicId: t1.id,
        quizType: 'TOPIC',
        questionResults: qs.slice(0, 3).map((q) => ({ questionId: q.id, selectedAnswer: 2 })),
      });
      expect(allWrong.body).toMatchObject({ score: 0, correctCount: 0, incorrectCount: 3 });

      // Repeated attempts check: bestQuizScore=83, lastQuizScore=0, quizPassed=true; incomplete resources -> completed=false
      let prog = (await studentAgent.get(`/api/progress/subjects/${sub.id}`)).body.topics[0];
      expect(prog).toMatchObject({
        bestQuizScore: 83,
        lastQuizScore: 0,
        quizPassed: true,
        allResourcesCompleted: false,
        completed: false,
      });

      // Completing resource + passing quiz (100%) auto-completes topic
      await studentAgent.post(`/api/progress/resources/${r1.id}/complete`);
      const allRight = await studentAgent.post('/api/quiz-attempts').send({
        subjectId: sub.id,
        topicId: t1.id,
        quizType: 'TOPIC',
        questionResults: qs.slice(0, 3).map((q) => ({ questionId: q.id, selectedAnswer: 0 })),
      });
      expect(allRight.body).toMatchObject({ score: 100, correctCount: 3, incorrectCount: 0 });

      prog = (await studentAgent.get(`/api/progress/subjects/${sub.id}`)).body.topics[0];
      expect(prog).toMatchObject({
        bestQuizScore: 100,
        lastQuizScore: 100,
        quizPassed: true,
        completed: true,
      });
    });
  });

  describe('5 & 6. Analytics States & Multi-Stage Transaction Rollback', () => {
    it('computes accurate analytics when enrolled with zero quiz attempts, and rolls back when LessonProgress.save fails mid-transaction', async () => {
      const { agent: studentAgent, user: studentUser } = await createAuthenticatedAgent(app, {
        username: 'tx_lp_student',
        role: ROLES.STUDENT,
      });

      const sub = (await adminAgent.post('/api/subjects').send({ name: 'Analytics Sub' })).body;
      const t1 = (await adminAgent.post('/api/topics').send({ subjectId: sub.id, name: 'T1', order: 1 })).body;
      await adminAgent.post('/api/topics').send({ subjectId: sub.id, name: 'T2', order: 2 });
      const q1 = (
        await adminAgent.post('/api/questions').send({
          subjectId: sub.id,
          topicId: t1.id,
          question: 'Q1',
          options: ['A', 'B', 'C', 'D'],
          correctAnswer: 0,
        })
      ).body;

      await studentAgent.post('/api/enrollments').send({ subjectId: sub.id });

      // Enrolled with 2 topics, 0 attempts
      const beforeAttempts = (await studentAgent.get('/api/analytics/me')).body;
      expect(beforeAttempts.enrollmentStats).toMatchObject({
        totalSubjectsEnrolled: 1,
        completedSubjects: 0,
        inProgressSubjects: 0,
        overallLearningProgress: 0,
        totalTopicsCount: 2,
      });
      expect(beforeAttempts.quizStats).toEqual({
        totalQuizzesAttempted: 0,
        averageQuizScore: null,
        bestQuizPerformance: null,
        latestScore: null,
      });
      expect(beforeAttempts.mastery.notStartedTopics).toHaveLength(2);

      // Fail progressRepository.updateTopicState AFTER quizAttemptRepository.createAttempt has executed inside the transaction
      vi.spyOn(progressRepository, 'updateTopicState').mockRejectedValueOnce(new Error('Simulated LessonProgress failure'));

      const failedSubmit = await studentAgent.post('/api/quiz-attempts').send({
        subjectId: sub.id,
        topicId: t1.id,
        quizType: 'TOPIC',
        questionResults: [{ questionId: q1.id, selectedAnswer: 0 }],
      });
      expect(failedSubmit.status).toBe(500);

      // Entire transaction rolled back: QuizAttempt was NOT committed!
      expect(await quizAttemptRepository.countAll({ studentId: studentUser.pgId })).toBe(0);
      expect(await progressRepository.countAll({ studentId: studentUser.pgId })).toBe(0);
      const pgSub = await subjectRepository.findByLegacyMongoId(sub.id);
      const enrollment = await enrollmentRepository.findByStudentAndSubject(studentUser.pgId, pgSub.id);
      expect(enrollment.status).toBe(ENROLLMENT_STATUSES.ENROLLED);
    });
  });
});
