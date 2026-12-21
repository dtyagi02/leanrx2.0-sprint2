import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { closePgPool } from '../src/config/postgres.js';
import { ROLES } from '../src/modules/identity/identity.constants.js';
import { ENROLLMENT_STATUSES } from '../src/modules/enrollments/enrollment.constants.js';
import { enrollmentRepository } from '../src/modules/enrollments/enrollment.repository.js';
import { progressRepository } from '../src/modules/progress/progress.repository.js';
import { quizAttemptRepository } from '../src/modules/quizzes/quizAttempt.repository.js';
import { subjectRepository } from '../src/modules/subjects/subject.repository.js';
import { allocateTransitionalMongoId } from '../src/utils/pgRepositoryUtils.js';
import { createAuthenticatedAgent } from './helpers/authTestHelper.js';
import { clearPgUsers } from './helpers/pgIdentityTestHelper.js';

async function setupQuizCurriculum(adminAgent) {
  const subjectA = (await adminAgent.post('/api/subjects').send({ name: 'Java' })).body;
  const subjectB = (await adminAgent.post('/api/subjects').send({ name: 'Python' })).body;

  const topic1 = (await adminAgent.post('/api/topics').send({ subjectId: subjectA.id, name: 'Basics', order: 1 })).body;
  const topic2 = (await adminAgent.post('/api/topics').send({ subjectId: subjectA.id, name: 'OOP', order: 2 })).body;
  const topicB1 = (await adminAgent.post('/api/topics').send({ subjectId: subjectB.id, name: 'Py Basics', order: 1 })).body;

  const r1 = (await adminAgent.post('/api/resources').send({ topicId: topic1.id, title: 'Java Doc', url: 'https://example.com/j1' })).body;
  const r2 = (await adminAgent.post('/api/resources').send({ topicId: topic2.id, title: 'OOP Doc', url: 'https://example.com/j2' })).body;

  const q1 = (
    await adminAgent.post('/api/questions').send({
      subjectId: subjectA.id,
      topicId: topic1.id,
      question: 'Q1 Basics',
      options: ['A', 'B', 'C', 'D'],
      correctAnswer: 0,
      explanation: 'Exp 1',
    })
  ).body;
  const q2 = (
    await adminAgent.post('/api/questions').send({
      subjectId: subjectA.id,
      topicId: topic1.id,
      question: 'Q2 Basics',
      options: ['A', 'B', 'C', 'D'],
      correctAnswer: 1,
      explanation: 'Exp 2',
    })
  ).body;
  const q3 = (
    await adminAgent.post('/api/questions').send({
      subjectId: subjectA.id,
      topicId: topic2.id,
      question: 'Q3 OOP',
      options: ['A', 'B', 'C', 'D'],
      correctAnswer: 2,
      explanation: 'Exp 3',
    })
  ).body;
  const qB = (
    await adminAgent.post('/api/questions').send({
      subjectId: subjectB.id,
      topicId: topicB1.id,
      question: 'Q Python',
      options: ['A', 'B', 'C', 'D'],
      correctAnswer: 3,
      explanation: 'Exp Py',
    })
  ).body;

  return { subjectA, subjectB, topic1, topic2, topicB1, r1, r2, q1, q2, q3, qB };
}

describe('Phase 4: Quiz Grading, Security, Progress Integration & Atomic Rollback (PostgreSQL)', () => {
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
      username: 'p4_admin',
      role: ROLES.ADMIN,
    }));
    ({ agent: studentAAgent, user: studentAUser } = await createAuthenticatedAgent(app, {
      username: 'p4_student_a',
      role: ROLES.STUDENT,
    }));
    ({ agent: studentBAgent } = await createAuthenticatedAgent(app, {
      username: 'p4_student_b',
      role: ROLES.STUDENT,
    }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await closePgPool();
  });

  describe('Quiz Submission Validation & Authoritative Grading', () => {
    it('grades on the server, ignores tampered client scores/correctness, and returns review details post-submission only', async () => {
      const { subjectA, topic1, q1, q2 } = await setupQuizCurriculum(adminAgent);

      // Non-enrolled student cannot submit
      const notEnrolled = await studentAAgent.post('/api/quiz-attempts').send({
        subjectId: subjectA.id,
        topicId: topic1.id,
        quizType: 'TOPIC',
        questionResults: [{ questionId: q1.id, selectedAnswer: 0 }],
      });
      expect(notEnrolled.status).toBe(403);

      // ADMIN cannot submit student quiz attempt
      const adminSubmit = await adminAgent.post('/api/quiz-attempts').send({
        subjectId: subjectA.id,
        topicId: topic1.id,
        quizType: 'TOPIC',
        questionResults: [{ questionId: q1.id, selectedAnswer: 0 }],
      });
      expect(adminSubmit.status).toBe(403);

      await studentAAgent.post('/api/enrollments').send({ subjectId: subjectA.id });

      // Verify pre-submission Question GET still hides correctAnswer and explanation
      const preQuizQuestions = await studentAAgent.get(`/api/questions?topicId=${topic1.id}`);
      expect(preQuizQuestions.status).toBe(200);
      expect(preQuizQuestions.text).not.toContain('correctAnswer');
      expect(preQuizQuestions.text).not.toContain('Exp 1');

      // Submit tampered payload claiming score=100 and correct=true, while actually getting 1 of 2 right (q1=0 right, q2=0 wrong)
      const submitRes = await studentAAgent.post('/api/quiz-attempts').send({
        studentId: allocateTransitionalMongoId(), // must be ignored
        score: 100,
        total: 99,
        subjectId: subjectA.id,
        topicId: topic1.id,
        quizType: 'TOPIC',
        topicScores: [{ topicId: topic1.id, correct: 2, total: 2, score: 100 }],
        questionResults: [
          { questionId: q1.id, subjectId: subjectA.id, topicId: topic1.id, selectedAnswer: 0, correct: false },
          { questionId: q2.id, subjectId: subjectA.id, topicId: topic1.id, selectedAnswer: 0, correct: true },
        ],
      });

      expect(submitRes.status).toBe(201);
      expect(submitRes.body).toMatchObject({
        studentId: studentAUser.id,
        subjectId: subjectA.id,
        topicId: topic1.id,
        quizType: 'TOPIC',
        score: 50,
        percentage: 50,
        total: 2,
        correctCount: 1,
        incorrectCount: 1,
      });
      expect(submitRes.body.topicScores).toEqual([
        { topicId: topic1.id, correct: 1, total: 2, score: 50 },
      ]);
      expect(submitRes.body.questionResults).toEqual([
        {
          questionId: q1.id,
          subjectId: subjectA.id,
          topicId: topic1.id,
          question: 'Q1 Basics',
          options: ['A', 'B', 'C', 'D'],
          selectedAnswer: 0,
          correctAnswer: 0,
          correct: true,
          explanation: 'Exp 1',
        },
        {
          questionId: q2.id,
          subjectId: subjectA.id,
          topicId: topic1.id,
          question: 'Q2 Basics',
          options: ['A', 'B', 'C', 'D'],
          selectedAnswer: 0,
          correctAnswer: 1,
          correct: false,
          explanation: 'Exp 2',
        },
      ]);

      // Student B cannot access Student A's attempt
      expect((await studentBAgent.get(`/api/quiz-attempts/${submitRes.body.id}`)).status).toBe(403);
      expect((await studentBAgent.get('/api/quiz-attempts')).body).toEqual([]);
    });

    it('rejects empty questionResults, duplicates, cross-topic, cross-subject, invalid quizType, and missing fields', async () => {
      const { subjectA, subjectB, topic1, topic2, topicB1, q1, q3, qB } = await setupQuizCurriculum(adminAgent);
      await studentAAgent.post('/api/enrollments').send({ subjectId: subjectA.id });

      // Empty questionResults
      expect(
        (await studentAAgent.post('/api/quiz-attempts').send({
          subjectId: subjectA.id,
          topicId: topic1.id,
          quizType: 'TOPIC',
          questionResults: [],
        })).status
      ).toBe(400);

      // Missing required fields
      expect((await studentAAgent.post('/api/quiz-attempts').send({ subjectId: subjectA.id })).status).toBe(400);

      // Invalid quizType
      expect(
        (await studentAAgent.post('/api/quiz-attempts').send({
          subjectId: subjectA.id,
          topicId: topic1.id,
          quizType: 'PRACTICE',
          questionResults: [{ questionId: q1.id, selectedAnswer: 0 }],
        })).status
      ).toBe(400);

      // SUBJECT quiz with non-null topicId
      expect(
        (await studentAAgent.post('/api/quiz-attempts').send({
          subjectId: subjectA.id,
          topicId: topic1.id,
          quizType: 'SUBJECT',
          questionResults: [{ questionId: q1.id, selectedAnswer: 0 }],
        })).status
      ).toBe(400);

      // TOPIC quiz missing topicId
      expect(
        (await studentAAgent.post('/api/quiz-attempts').send({
          subjectId: subjectA.id,
          topicId: null,
          quizType: 'TOPIC',
          questionResults: [{ questionId: q1.id, selectedAnswer: 0 }],
        })).status
      ).toBe(400);

      // Invalid / nonexistent Question ID
      expect(
        (await studentAAgent.post('/api/quiz-attempts').send({
          subjectId: subjectA.id,
          topicId: topic1.id,
          quizType: 'TOPIC',
          questionResults: [{ questionId: 'bad-id', selectedAnswer: 0 }],
        })).status
      ).toBe(400);
      expect(
        (await studentAAgent.post('/api/quiz-attempts').send({
          subjectId: subjectA.id,
          topicId: topic1.id,
          quizType: 'TOPIC',
          questionResults: [{ questionId: allocateTransitionalMongoId(), selectedAnswer: 0 }],
        })).status
      ).toBe(404);

      // Duplicate Question ID
      expect(
        (await studentAAgent.post('/api/quiz-attempts').send({
          subjectId: subjectA.id,
          topicId: topic1.id,
          quizType: 'TOPIC',
          questionResults: [
            { questionId: q1.id, selectedAnswer: 0 },
            { questionId: q1.id, selectedAnswer: 1 },
          ],
        })).status
      ).toBe(400);

      // Cross-Topic submission (question from topic2 submitted in topic1 quiz)
      const crossTopic = await studentAAgent.post('/api/quiz-attempts').send({
        subjectId: subjectA.id,
        topicId: topic1.id,
        quizType: 'TOPIC',
        questionResults: [{ questionId: q3.id, selectedAnswer: 2 }],
      });
      expect(crossTopic.status).toBe(400);
      expect(crossTopic.body.message).toMatch(/specified topic/i);

      // Cross-Subject submission (question from subjectB submitted in subjectA quiz)
      const crossSubject = await studentAAgent.post('/api/quiz-attempts').send({
        subjectId: subjectA.id,
        topicId: null,
        quizType: 'SUBJECT',
        questionResults: [{ questionId: qB.id, selectedAnswer: 3 }],
      });
      expect(crossSubject.status).toBe(400);
      expect(crossSubject.body.message).toMatch(/specified subject/i);

      // Topic belonging to Subject B passed under Subject A
      expect(
        (await studentAAgent.post('/api/quiz-attempts').send({
          subjectId: subjectA.id,
          topicId: topicB1.id,
          quizType: 'TOPIC',
          questionResults: [{ questionId: qB.id, selectedAnswer: 3 }],
        })).status
      ).toBe(400);
    });
  });

  describe('Quiz-to-Progress Integration, History & Atomic Rollback', () => {
    it('integrates independent topic scores into LessonProgress and Enrollment status cleanly', async () => {
      const { subjectA, topic1, topic2, r1, r2, q1, q2, q3 } = await setupQuizCurriculum(adminAgent);
      await studentAAgent.post('/api/enrollments').send({ subjectId: subjectA.id });

      // 1. Failing TOPIC quiz on topic1 (0/2 = 0%): updates progress activity -> IN_PROGRESS, quizPassed=false
      await studentAAgent.post('/api/quiz-attempts').send({
        subjectId: subjectA.id,
        topicId: topic1.id,
        quizType: 'TOPIC',
        questionResults: [
          { questionId: q1.id, selectedAnswer: -1 }, // unanswered -> incorrect
          { questionId: q2.id, selectedAnswer: 0 },
        ],
      });

      let prog = (await studentAAgent.get(`/api/progress/subjects/${subjectA.id}`)).body;
      expect(prog.status).toBe(ENROLLMENT_STATUSES.IN_PROGRESS);
      expect(prog.topics.find((t) => t.topicId === topic1.id)).toMatchObject({
        completed: false,
        quizPassed: false,
        bestQuizScore: 0,
      });

      // 2. Passing SUBJECT quiz: topic1 = 2/2 (100%), topic2 = 0/1 (0%), overall = 2/3 = 67%
      // Note: topic1 does NOT have resources completed yet, so topic1 must stay completed=false!
      // And topic2 must receive its OWN 0% score (not overall 67%)!
      const subjectAttempt = await studentAAgent.post('/api/quiz-attempts').send({
        subjectId: subjectA.id,
        topicId: null,
        quizType: 'SUBJECT',
        questionResults: [
          { questionId: q1.id, selectedAnswer: 0 },
          { questionId: q2.id, selectedAnswer: 1 },
          { questionId: q3.id, selectedAnswer: 0 }, // wrong (correct is 2)
        ],
      });
      expect(subjectAttempt.status).toBe(201);
      expect(subjectAttempt.body.score).toBe(67);

      prog = (await studentAAgent.get(`/api/progress/subjects/${subjectA.id}`)).body;
      expect(prog.topics.find((t) => t.topicId === topic1.id)).toMatchObject({
        bestQuizScore: 100,
        quizPassed: true,
        allResourcesCompleted: false,
        completed: false,
      });
      expect(prog.topics.find((t) => t.topicId === topic2.id)).toMatchObject({
        bestQuizScore: 0,
        quizPassed: false, // independent topic2 score 0%, NOT overall 67%
        completed: false,
      });

      // 3. Complete r1 -> topic1 now has all resources + quizPassed=true -> topic1 can complete!
      await studentAAgent.post(`/api/progress/resources/${r1.id}/complete`);
      await studentAAgent.post(`/api/progress/topics/${topic1.id}/complete`);

      prog = (await studentAAgent.get(`/api/progress/subjects/${subjectA.id}`)).body;
      expect(prog.progressPercent).toBe(50);
      expect(prog.status).toBe(ENROLLMENT_STATUSES.IN_PROGRESS);

      // 4. Complete r2 and then pass topic2 quiz (100%) -> auto-completes topic2 AND marks subject COMPLETED!
      await studentAAgent.post(`/api/progress/resources/${r2.id}/complete`);
      await studentAAgent.post('/api/quiz-attempts').send({
        subjectId: subjectA.id,
        topicId: topic2.id,
        quizType: 'TOPIC',
        questionResults: [{ questionId: q3.id, selectedAnswer: 2 }],
      });

      prog = (await studentAAgent.get(`/api/progress/subjects/${subjectA.id}`)).body;
      expect(prog.completedTopicsCount).toBe(2);
      expect(prog.progressPercent).toBe(100);
      expect(prog.status).toBe(ENROLLMENT_STATUSES.COMPLETED);

      // 5. Quiz history: newest first, subject/topic filters, pagination
      const allHistory = await studentAAgent.get('/api/quiz-attempts');
      expect(allHistory.status).toBe(200);
      expect(allHistory.body).toHaveLength(3);
      expect(allHistory.body[0].topicId).toBe(topic2.id); // newest
      expect(allHistory.body[2].topicId).toBe(topic1.id); // oldest

      const topic1History = await studentAAgent.get(`/api/quiz-attempts?topicId=${topic1.id}`);
      expect(topic1History.body).toHaveLength(1);

      const page1 = await studentAAgent.get(`/api/quiz-attempts?subjectId=${subjectA.id}&page=1&limit=2`);
      expect(page1.body.items).toHaveLength(2);
      expect(page1.body.pagination).toEqual({
        page: 1,
        limit: 2,
        totalItems: 3,
        totalPages: 2,
        hasNextPage: true,
        hasPrevPage: false,
      });
    });

    it('rolls back QuizAttempt, LessonProgress, and Enrollment changes atomically when progress integration fails mid-transaction', async () => {
      const { subjectA, topic1, q1 } = await setupQuizCurriculum(adminAgent);
      await studentAAgent.post('/api/enrollments').send({ subjectId: subjectA.id });

      vi.spyOn(enrollmentRepository, 'updateStatusById').mockRejectedValueOnce(
        new Error('Simulated failure during progress integration')
      );

      const res = await studentAAgent.post('/api/quiz-attempts').send({
        subjectId: subjectA.id,
        topicId: topic1.id,
        quizType: 'TOPIC',
        questionResults: [{ questionId: q1.id, selectedAnswer: 0 }],
      });
      expect(res.status).toBe(500);

      // Full rollback: zero attempts, zero progress docs, enrollment still ENROLLED
      expect(await quizAttemptRepository.countAll()).toBe(0);
      expect(await progressRepository.countAll()).toBe(0);
      const pgSubA = await subjectRepository.findByLegacyMongoId(subjectA.id);
      const enrollment = await enrollmentRepository.findByStudentAndSubject(
        studentAUser.pgId,
        pgSubA.id
      );
      expect(enrollment.status).toBe(ENROLLMENT_STATUSES.ENROLLED);
    });
  });
});

describe('Phase 4: PostgreSQL Quiz Transaction Atomicity & Concurrency Without MongoDB', () => {
  let app;
  let adminAgent;
  let studentAgent;

  beforeAll(() => {
    app = createApp();
  });

  beforeEach(async () => {
    await clearPgUsers();
    ({ agent: adminAgent } = await createAuthenticatedAgent(app, { username: 'p4_st_admin', role: ROLES.ADMIN }));
    ({ agent: studentAgent } = await createAuthenticatedAgent(app, { username: 'p4_st_stud', role: ROLES.STUDENT }));
  });

  afterAll(async () => {
    await closePgPool();
  });

  it('commits concurrent quiz submissions in PostgreSQL without lost updates or any MongoDB connection', async () => {
    const sub = (await adminAgent.post('/api/subjects').send({ name: 'Concurrent Quiz Sub' })).body;
    const topic = (await adminAgent.post('/api/topics').send({ subjectId: sub.id, name: 'T1' })).body;
    const q = (
      await adminAgent.post('/api/questions').send({
        subjectId: sub.id,
        topicId: topic.id,
        question: 'Q?',
        options: ['1', '2', '3', '4'],
        correctAnswer: 0,
      })
    ).body;
    await studentAgent.post('/api/enrollments').send({ subjectId: sub.id });

    const [failingRes, passingRes] = await Promise.all([
      studentAgent.post('/api/quiz-attempts').send({
        subjectId: sub.id,
        topicId: topic.id,
        quizType: 'TOPIC',
        questionResults: [{ questionId: q.id, selectedAnswer: 1 }],
      }),
      studentAgent.post('/api/quiz-attempts').send({
        subjectId: sub.id,
        topicId: topic.id,
        quizType: 'TOPIC',
        questionResults: [{ questionId: q.id, selectedAnswer: 0 }],
      }),
    ]);

    expect(failingRes.status).toBe(201);
    expect(passingRes.status).toBe(201);
    expect(await quizAttemptRepository.countAll()).toBe(2);

    const prog = (await studentAgent.get(`/api/progress/subjects/${sub.id}`)).body;
    expect(prog.status).toBe(ENROLLMENT_STATUSES.COMPLETED);
    expect(prog.topics[0]).toMatchObject({
      completed: true,
      quizPassed: true,
      bestQuizScore: 100,
    });
  });
});

