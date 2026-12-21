import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { closePgPool } from '../src/config/postgres.js';
import { ROLES } from '../src/modules/identity/identity.constants.js';
import { ENROLLMENT_STATUSES } from '../src/modules/enrollments/enrollment.constants.js';
import { enrollmentRepository } from '../src/modules/enrollments/enrollment.repository.js';
import { progressRepository } from '../src/modules/progress/progress.repository.js';
import { questionRepository } from '../src/modules/questions/question.repository.js';
import { QUIZ_TYPES } from '../src/modules/quizzes/quizAttempt.constants.js';
import { toQuizAttemptResponse } from '../src/modules/quizzes/quizAttempt.mapper.js';
import { quizAttemptRepository } from '../src/modules/quizzes/quizAttempt.repository.js';
import { subjectRepository } from '../src/modules/subjects/subject.repository.js';
import { topicRepository } from '../src/modules/topics/topic.repository.js';
import { allocateTransitionalMongoId } from '../src/utils/pgRepositoryUtils.js';
import { createAuthenticatedAgent } from './helpers/authTestHelper.js';
import { clearPgUsers } from './helpers/pgIdentityTestHelper.js';

describe('Phase 4: Student Analytics, Learning Path Rules, Admin Oversight & Reports', () => {
  let app;
  let adminAgent;
  let studentAAgent;
  let studentAUser;
  let studentBAgent;
  let studentBUser;

  beforeAll(() => {
    app = createApp();
  });

  beforeEach(async () => {
    await clearPgUsers();

    ({ agent: adminAgent } = await createAuthenticatedAgent(app, {
      username: 'p4_ad_admin',
      role: ROLES.ADMIN,
      name: 'Admin',
    }));
    ({ agent: studentAAgent, user: studentAUser } = await createAuthenticatedAgent(app, {
      username: 'p4_ad_stud_a',
      role: ROLES.STUDENT,
      name: 'Alice',
    }));
    ({ agent: studentBAgent, user: studentBUser } = await createAuthenticatedAgent(app, {
      username: 'p4_ad_stud_b',
      role: ROLES.STUDENT,
      name: 'Bob',
    }));
  });

  afterAll(async () => {
    await closePgPool();
  });

  describe('Student Analytics & Learning Path Preservation', () => {
    it('handles empty state cleanly with zero division-by-zero errors', async () => {
      const res = await studentAAgent.get('/api/analytics/me');
      expect(res.status).toBe(200);
      expect(res.body.enrollmentStats).toEqual({
        totalSubjectsEnrolled: 0,
        completedSubjects: 0,
        inProgressSubjects: 0,
        overallLearningProgress: 0,
        completedTopicsCount: 0,
        totalTopicsCount: 0,
      });
      expect(res.body.quizStats).toEqual({
        totalQuizzesAttempted: 0,
        averageQuizScore: null,
        bestQuizPerformance: null,
        latestScore: null,
      });
      expect(res.body.mastery).toMatchObject({
        strongTopics: [],
        developingTopics: [],
        weakTopics: [],
        notStartedTopics: [],
        reviewDueTopics: [],
      });
    });

    it('calculates mastery classifications, trends, 14-day review due dates, and priority recommendations scoped to student', async () => {
      const sub = (await adminAgent.post('/api/subjects').send({ name: 'Java' })).body;
      const t1 = (await adminAgent.post('/api/topics').send({ subjectId: sub.id, name: 'Basics', order: 1 })).body;
      const t2 = (
        await adminAgent.post('/api/topics').send({
          subjectId: sub.id,
          name: 'OOP',
          order: 2,
          prerequisites: 'Basics',
        })
      ).body;
      const t3 = (await adminAgent.post('/api/topics').send({ subjectId: sub.id, name: 'Collections', order: 3 })).body;
      const q1 = (
        await adminAgent.post('/api/questions').send({
          subjectId: sub.id,
          topicId: t1.id,
          question: 'Q1',
          options: ['A', 'B', 'C', 'D'],
          correctAnswer: 0,
        })
      ).body;

      const enrollA = (await studentAAgent.post('/api/enrollments').send({ subjectId: sub.id })).body;
      await studentBAgent.post('/api/enrollments').send({ subjectId: sub.id });

      const now = Date.now();
      const sixteenDaysAgo = new Date(now - 16 * 24 * 60 * 60 * 1000);
      const twoDaysAgo = new Date(now - 2 * 24 * 60 * 60 * 1000);
      const oneDayAgo = new Date(now - 1 * 24 * 60 * 60 * 1000);
      const twelveHoursAgo = new Date(now - 12 * 60 * 60 * 1000);

      const [pgSub, pgT1, pgT2, pgT3, pgQ1, pgEnrollA] = await Promise.all([
        subjectRepository.findByLegacyMongoId(sub.id),
        topicRepository.findByLegacyMongoId(t1.id),
        topicRepository.findByLegacyMongoId(t2.id),
        topicRepository.findByLegacyMongoId(t3.id),
        questionRepository.findByLegacyMongoId(q1.id),
        enrollmentRepository.findByLegacyMongoId(enrollA.id),
      ]);

      // Seed attempts for Student A:
      // t1 = Strong (90%), assessed 16 days ago -> review due!
      // t2 = Needs attention (declining: 70% -> 40%)
      // t3 = Developing (65%)
      const seededAttempts = [
        {
          studentId: studentAUser.pgId,
          subjectId: pgSub.id,
          topicId: pgT1.id,
          originalTopicId: t1.id,
          quizType: QUIZ_TYPES.TOPIC,
          score: 90,
          total: 1,
          correctCount: 1,
          incorrectCount: 0,
          topicScores: [{ topicId: pgT1.id, originalTopicId: t1.id, correct: 1, total: 1, score: 90 }],
          questionResults: [{ questionId: pgQ1.id, originalQuestionId: q1.id, subjectId: pgSub.id, topicId: pgT1.id, originalTopicId: t1.id, questionText: 'Q1', options: ['A', 'B', 'C', 'D'], selectedAnswer: 0, correctAnswer: 0, correct: true }],
          attemptedAt: sixteenDaysAgo,
        },
        {
          studentId: studentAUser.pgId,
          subjectId: pgSub.id,
          topicId: pgT2.id,
          originalTopicId: t2.id,
          quizType: QUIZ_TYPES.TOPIC,
          score: 70,
          total: 1,
          correctCount: 1,
          incorrectCount: 0,
          topicScores: [{ topicId: pgT2.id, originalTopicId: t2.id, correct: 1, total: 1, score: 70 }],
          questionResults: [{ questionId: pgQ1.id, originalQuestionId: q1.id, subjectId: pgSub.id, topicId: pgT2.id, originalTopicId: t2.id, questionText: 'Q1', options: ['A', 'B', 'C', 'D'], selectedAnswer: 0, correctAnswer: 0, correct: true }],
          attemptedAt: twoDaysAgo,
        },
        {
          studentId: studentAUser.pgId,
          subjectId: pgSub.id,
          topicId: pgT2.id,
          originalTopicId: t2.id,
          quizType: QUIZ_TYPES.TOPIC,
          score: 40,
          total: 1,
          correctCount: 0,
          incorrectCount: 1,
          topicScores: [{ topicId: pgT2.id, originalTopicId: t2.id, correct: 0, total: 1, score: 40 }],
          questionResults: [{ questionId: pgQ1.id, originalQuestionId: q1.id, subjectId: pgSub.id, topicId: pgT2.id, originalTopicId: t2.id, questionText: 'Q1', options: ['A', 'B', 'C', 'D'], selectedAnswer: 1, correctAnswer: 0, correct: false }],
          attemptedAt: oneDayAgo,
        },
        {
          studentId: studentAUser.pgId,
          subjectId: pgSub.id,
          topicId: pgT3.id,
          originalTopicId: t3.id,
          quizType: QUIZ_TYPES.TOPIC,
          score: 65,
          total: 1,
          correctCount: 1,
          incorrectCount: 0,
          topicScores: [{ topicId: pgT3.id, originalTopicId: t3.id, correct: 1, total: 1, score: 65 }],
          questionResults: [{ questionId: pgQ1.id, originalQuestionId: q1.id, subjectId: pgSub.id, topicId: pgT3.id, originalTopicId: t3.id, questionText: 'Q1', options: ['A', 'B', 'C', 'D'], selectedAnswer: 0, correctAnswer: 0, correct: true }],
          attemptedAt: twelveHoursAgo,
        },
        // Attempt belonging to Student B must NOT leak into Student A analytics
        {
          studentId: studentBUser.pgId,
          subjectId: pgSub.id,
          topicId: pgT3.id,
          originalTopicId: t3.id,
          quizType: QUIZ_TYPES.TOPIC,
          score: 100,
          total: 1,
          correctCount: 1,
          incorrectCount: 0,
          topicScores: [{ topicId: pgT3.id, originalTopicId: t3.id, correct: 1, total: 1, score: 100 }],
          questionResults: [{ questionId: pgQ1.id, originalQuestionId: q1.id, subjectId: pgSub.id, topicId: pgT3.id, originalTopicId: t3.id, questionText: 'Q1', options: ['A', 'B', 'C', 'D'], selectedAnswer: 0, correctAnswer: 0, correct: true }],
          attemptedAt: new Date(),
        },
      ];
      for (const payload of seededAttempts) {
        await quizAttemptRepository.createAttempt({
          ...payload,
          legacyMongoId: allocateTransitionalMongoId(),
        });
      }

      await progressRepository.insertBackfilled({
        legacyMongoId: allocateTransitionalMongoId(),
        studentId: studentAUser.pgId,
        enrollmentId: pgEnrollA.id,
        subjectId: pgSub.id,
        topicId: pgT1.id,
        completed: true,
        completedAt: sixteenDaysAgo,
        lastAccessedAt: sixteenDaysAgo,
      });
      await enrollmentRepository.updateStatusById(pgEnrollA.id, {
        status: ENROLLMENT_STATUSES.IN_PROGRESS,
      });

      const res = await studentAAgent.get('/api/analytics/me');
      expect(res.status).toBe(200);

      expect(res.body.enrollmentStats).toEqual({
        totalSubjectsEnrolled: 1,
        completedSubjects: 0,
        inProgressSubjects: 1,
        overallLearningProgress: 33,
        completedTopicsCount: 1,
        totalTopicsCount: 3,
      });
      expect(res.body.quizStats).toEqual({
        totalQuizzesAttempted: 4,
        averageQuizScore: 66, // Math.round((90+70+40+65)/4)
        bestQuizPerformance: 90,
        latestScore: 65,
      });

      expect(res.body.mastery.strongTopics.map((t) => t.id)).toEqual([t1.id]);
      expect(res.body.mastery.weakTopics.map((t) => t.id)).toEqual([t2.id]);
      expect(res.body.mastery.developingTopics.map((t) => t.id)).toEqual([t3.id]);
      expect(res.body.mastery.reviewDueTopics.map((t) => t.id)).toEqual([t1.id]);

      const t1Entry = res.body.mastery.topics.find((t) => t.id === t1.id);
      expect(t1Entry.isReviewDue).toBe(true);
      expect(t1Entry.reviewDueAt).toBeTruthy();

      const t2Entry = res.body.mastery.topics.find((t) => t.id === t2.id);
      expect(t2Entry.trend.trend).toBe('declining');
      expect(res.body.mastery.recommendedTopic.id).toBe(t2.id);
    });
  });

  describe('Admin Student Management, Quiz Oversight & Reports', () => {
    it('supports student listing, detail inspection, blocking/unblocking with instant session revocation, quiz oversight, and reports', async () => {
      const sub = (await adminAgent.post('/api/subjects').send({ name: 'Java', difficulty: 'Beginner' })).body;
      const t1 = (await adminAgent.post('/api/topics').send({ subjectId: sub.id, name: 'Basics', order: 1 })).body;
      const q1 = (
        await adminAgent.post('/api/questions').send({
          subjectId: sub.id,
          topicId: t1.id,
          question: 'Q1',
          options: ['A', 'B', 'C', 'D'],
          correctAnswer: 0,
        })
      ).body;

      await studentAAgent.post('/api/enrollments').send({ subjectId: sub.id });

      const [pgSub, pgT1, pgQ1] = await Promise.all([
        subjectRepository.findByLegacyMongoId(sub.id),
        topicRepository.findByLegacyMongoId(t1.id),
        questionRepository.findByLegacyMongoId(q1.id),
      ]);
      const createdAttempt = await quizAttemptRepository.createAttempt({
        legacyMongoId: allocateTransitionalMongoId(),
        studentId: studentAUser.pgId,
        subjectId: pgSub.id,
        topicId: pgT1.id,
        originalTopicId: t1.id,
        quizType: QUIZ_TYPES.TOPIC,
        score: 50,
        total: 1,
        correctCount: 0,
        incorrectCount: 1,
        topicScores: [{ topicId: pgT1.id, originalTopicId: t1.id, correct: 0, total: 1, score: 50 }],
        questionResults: [{ questionId: pgQ1.id, originalQuestionId: q1.id, subjectId: pgSub.id, topicId: pgT1.id, originalTopicId: t1.id, questionText: 'Q1', options: ['A', 'B', 'C', 'D'], selectedAnswer: 1, correctAnswer: 0, correct: false }],
      });
      const attempt = toQuizAttemptResponse(createdAttempt);

      // Students cannot access admin endpoints
      expect((await studentAAgent.get('/api/admin/students')).status).toBe(403);
      expect((await studentAAgent.get('/api/admin/students/metrics')).status).toBe(403);
      expect((await studentAAgent.get('/api/admin/quiz-attempts')).status).toBe(403);
      expect((await studentAAgent.get('/api/admin/reports')).status).toBe(403);

      // Admin metrics
      const metricsRes = await adminAgent.get('/api/admin/students/metrics');
      expect(metricsRes.status).toBe(200);
      expect(metricsRes.body).toEqual({ activeStudents: 1, averageAccuracy: 50 });

      // Admin roster (lightweight: subjects: [], latestScore: null)
      const rosterRes = await adminAgent.get('/api/admin/students');
      expect(rosterRes.status).toBe(200);
      expect(rosterRes.body).toHaveLength(2);
      const aliceRow = rosterRes.body.find((s) => s.id === studentAUser.id);
      expect(aliceRow).toEqual({
        id: studentAUser.id,
        name: 'Alice',
        username: 'p4_ad_stud_a',
        role: 'STUDENT',
        subjects: [],
        attempts: 1,
        accuracy: 50,
        latestScore: null,
        blocked: false,
      });
      expect(rosterRes.text).not.toContain('passwordHash');
      expect(rosterRes.text).not.toContain('tokenVersion');

      // Admin student detail
      const detailRes = await adminAgent.get(`/api/admin/students/${studentAUser.id}`);
      expect(detailRes.status).toBe(200);
      expect(detailRes.body).toMatchObject({
        id: studentAUser.id,
        subjects: ['Java'],
        attempts: 1,
        accuracy: 50,
        latestScore: 50,
        blocked: false,
      });
      expect(detailRes.body.enrollments).toHaveLength(1);
      expect(detailRes.body.progress.enrollments).toHaveLength(1);
      expect(detailRes.body.mastery.weakTopics).toHaveLength(1);

      // Admin student enrollments, progress & quiz history
      expect((await adminAgent.get(`/api/admin/students/${studentAUser.id}/enrollments`)).body).toHaveLength(1);
      expect((await adminAgent.get(`/api/admin/students/${studentAUser.id}/progress`)).body.enrollments).toHaveLength(1);
      expect((await adminAgent.get(`/api/admin/students/${studentAUser.id}/quiz-attempts`)).body).toHaveLength(1);
      expect((await adminAgent.get(`/api/admin/students/${studentAUser.id}/quiz-attempts/${attempt.id}`)).status).toBe(200);
      expect((await adminAgent.get(`/api/admin/students/${studentBUser.id}/quiz-attempts/${attempt.id}`)).status).toBe(404);

      // Admin global quiz attempts & single attempt endpoint
      const allAttempts = await adminAgent.get(`/api/admin/quiz-attempts?studentId=${studentAUser.id}&subjectId=${sub.id}`);
      expect(allAttempts.status).toBe(200);
      expect(allAttempts.body).toHaveLength(1);
      expect((await adminAgent.get(`/api/admin/quiz-attempts/${attempt.id}`)).status).toBe(200);

      // Admin reports
      const reportsRes = await adminAgent.get('/api/admin/reports');
      expect(reportsRes.status).toBe(200);
      expect(reportsRes.body.summary).toEqual({
        totalStudents: 2,
        activeStudents: 1,
        totalAttempts: 1,
        averageAccuracy: 50,
        totalEnrollments: 1,
        completedEnrollments: 0,
      });
      expect(reportsRes.body.subjects[0]).toMatchObject({
        subjectId: sub.id,
        name: 'Java',
        enrolledCount: 1,
        attemptCount: 1,
        averageScore: 50,
      });
      expect(reportsRes.body.topics[0]).toMatchObject({
        topicId: t1.id,
        attemptCount: 1,
        averageScore: 50,
        needsAttentionCount: 1,
      });

      // Block student -> immediately revokes active session
      expect((await studentAAgent.get('/api/auth/me')).status).toBe(200);
      const blockRes = await adminAgent.patch(`/api/admin/students/${studentAUser.id}/block`);
      expect(blockRes.status).toBe(200);
      expect(blockRes.body.blocked).toBe(true);

      // Existing studentAAgent cookie is rejected immediately without waiting for JWT expiry
      expect((await studentAAgent.get('/api/auth/me')).status).toBe(401);
      // Re-login while blocked fails with 403
      const blockedLogin = await studentAAgent.post('/api/auth/login').send({
        username: 'p4_ad_stud_a',
        password: 'Password123!',
      });
      expect(blockedLogin.status).toBe(403);
      expect(blockedLogin.body.message).toBe('access denied from the admin');

      // Unblock restores access
      const unblockRes = await adminAgent.patch(`/api/admin/students/${studentAUser.id}/unblock`);
      expect(unblockRes.status).toBe(200);
      expect(unblockRes.body.blocked).toBe(false);

      const relogin = await studentAAgent.post('/api/auth/login').send({
        username: 'p4_ad_stud_a',
        password: 'Password123!',
      });
      expect(relogin.status).toBe(200);
    });
  });
});

