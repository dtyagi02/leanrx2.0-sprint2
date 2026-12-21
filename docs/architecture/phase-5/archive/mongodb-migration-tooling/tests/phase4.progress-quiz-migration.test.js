import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import { closePgPool, getPgPool } from '../src/config/postgres.js';
import { migrateCurriculumAndEnrollments } from '../src/database/scripts/migrateCurriculumAndEnrollments.js';
import { migrateProgressAndQuizzes } from '../src/database/scripts/migrateProgressAndQuizzes.js';
import { migrateUsers } from '../src/database/scripts/migrateUsers.js';
import { ROLES, User } from '../src/modules/auth/user.model.js';
import { ENROLLMENT_STATUSES, Enrollment } from '../src/modules/enrollments/enrollment.model.js';
import { LessonProgress } from '../src/modules/progress/lessonProgress.model.js';
import { progressRepository } from '../src/modules/progress/progress.repository.js';
import { Question } from '../src/modules/questions/question.model.js';
import { QUIZ_TYPES } from '../src/modules/quizzes/quizAttempt.constants.js';
import { QuizAttempt } from '../src/modules/quizzes/quizAttempt.model.js';
import { quizAttemptRepository } from '../src/modules/quizzes/quizAttempt.repository.js';
import { Resource } from '../src/modules/resources/resource.model.js';
import { Subject } from '../src/modules/subjects/subject.model.js';
import { Topic } from '../src/modules/topics/topic.model.js';
import { isValidUuid } from '../src/utils/uuid.js';
import { clearPgUsers, ensurePgIdentityTestSchema } from './helpers/pgIdentityTestHelper.js';

const TEST_DB_URI = process.env.MONGO_TEST_URI || 'mongodb://127.0.0.1:27017/learnx_test_phase4_migration';

describe('Phase 4: Progress & QuizAttempt Idempotent Backfill and Historical Snapshot Preservation', () => {
  let app;

  beforeAll(async () => {
    await connectDatabase(TEST_DB_URI, { requireTransactions: false });
    await ensurePgIdentityTestSchema();
    app = createApp();
  });

  afterAll(async () => {
    if (mongoose.connection.readyState === 1 && mongoose.connection.db) {
      await mongoose.connection.db.dropDatabase();
    }
    await disconnectDatabase();
    await closePgPool();
  });

  beforeEach(async () => {
    await Promise.all([
      clearPgUsers(),
      User.deleteMany({}),
      Subject.deleteMany({}),
      Topic.deleteMany({}),
      Question.deleteMany({}),
      Resource.deleteMany({}),
      Enrollment.deleteMany({}),
      LessonProgress.deleteMany({}),
      QuizAttempt.deleteMany({}),
    ]);
  });

  it('migrates LessonProgress & QuizAttempt idempotently, preserves historical snapshots & legacy null fallbacks, and protects against live question edits', async () => {
    const passwordHash = await bcrypt.hash('Pass@1234', 10);
    const mongoStudent = await User.create({
      username: 'p4_mig_stud',
      name: 'Migration Learner',
      passwordHash,
      role: ROLES.STUDENT,
    });
    const mongoAdmin = await User.create({
      username: 'p4_mig_admin',
      name: 'Migration Admin',
      passwordHash,
      role: ROLES.ADMIN,
    });

    const mongoSub = await Subject.create({
      name: 'Distributed Systems',
      description: 'Consensus & Replication',
      difficulty: 'Advanced',
    });
    const mongoTopic = await Topic.create({
      subjectId: mongoSub._id,
      name: 'Raft Consensus',
      order: 1,
    });
    const mongoRes = await Resource.create({
      topicId: mongoTopic._id,
      title: 'Raft Paper Notes',
      type: 'Article',
      url: 'https://learnx.test/raft',
    });
    const mongoQ1 = await Question.create({
      subjectId: mongoSub._id,
      topicId: mongoTopic._id,
      question: 'Initial Raft leader election term rule?',
      options: ['Highest term wins', 'Lowest ID wins', 'Random server wins', 'Client chooses'],
      correctAnswer: 0,
      explanation: 'Servers advance terms on candidate elections.',
      difficulty: 'Medium',
    });

    const mongoEnroll = await Enrollment.create({
      studentId: mongoStudent._id,
      subjectId: mongoSub._id,
      status: ENROLLMENT_STATUSES.COMPLETED,
    });

    const staleDeletedResourceId = new mongoose.Types.ObjectId();
    const deletedLegacyTopicId = new mongoose.Types.ObjectId();
    const deletedLegacyQuestionId = new mongoose.Types.ObjectId();
    const historicalCompletedAt = new Date('2026-10-12T08:00:00.000Z');
    const historicalAttemptDate = new Date('2026-10-12T09:15:00.000Z');

    const mongoProg = await LessonProgress.create({
      studentId: mongoStudent._id,
      enrollmentId: mongoEnroll._id,
      subjectId: mongoSub._id,
      topicId: mongoTopic._id,
      completedResourceIds: [mongoRes._id, staleDeletedResourceId],
      completed: true,
      completedAt: historicalCompletedAt,
      bestQuizScore: 100,
      lastQuizScore: 100,
      quizPassed: true,
      lastQuizAt: historicalAttemptDate,
    });

    // Attempt 1: question still exists in Mongo/PG -> snapshot populated from PG question
    const mongoAttemptWithLiveQ = await QuizAttempt.create({
      studentId: mongoStudent._id,
      subjectId: mongoSub._id,
      topicId: mongoTopic._id,
      quizType: QUIZ_TYPES.TOPIC,
      score: 100,
      total: 1,
      correctCount: 1,
      incorrectCount: 0,
      topicScores: [{ topicId: mongoTopic._id, correct: 1, total: 1, score: 100 }],
      questionResults: [
        {
          questionId: mongoQ1._id,
          subjectId: mongoSub._id,
          topicId: mongoTopic._id,
          selectedAnswer: 0,
          correctAnswer: 0,
          correct: true,
          explanation: 'Servers advance terms on candidate elections.',
        },
      ],
      date: historicalAttemptDate,
    });

    // Attempt 2: topic & question were already deleted in Mongo before migration -> detached refs preserved with null question/options
    const mongoAttemptDeletedQ = await QuizAttempt.create({
      studentId: mongoStudent._id,
      subjectId: mongoSub._id,
      topicId: deletedLegacyTopicId,
      quizType: QUIZ_TYPES.TOPIC,
      score: 0,
      total: 1,
      correctCount: 0,
      incorrectCount: 1,
      topicScores: [{ topicId: deletedLegacyTopicId, correct: 0, total: 1, score: 0 }],
      questionResults: [
        {
          questionId: deletedLegacyQuestionId,
          subjectId: mongoSub._id,
          topicId: deletedLegacyTopicId,
          selectedAnswer: 2,
          correctAnswer: 1,
          correct: false,
          explanation: 'Old explanation',
        },
      ],
      date: new Date('2026-10-10T10:00:00.000Z'),
    });

    const pool = getPgPool();
    await migrateUsers({ mongoDb: mongoose.connection.db, pool, logger: null });
    await migrateCurriculumAndEnrollments({ mongoDb: mongoose.connection.db, pool, logger: null });

    const firstRun = await migrateProgressAndQuizzes({
      mongoDb: mongoose.connection.db,
      pool,
      logger: null,
    });
    expect(firstRun.verified).toBe(true);
    expect(firstRun.sourceCounts).toEqual({ lessonProgress: 1, quizAttempts: 2 });
    expect(firstRun.inserted).toEqual({ lessonProgress: 1, quizAttempts: 2 });
    expect(firstRun.skipped).toEqual({ lessonProgress: 0, quizAttempts: 0 });
    expect(firstRun.staleResourceIdsSkippedCount).toBe(1);
    expect(firstRun.detachedTopicRefsPreserved).toBeGreaterThanOrEqual(1);
    expect(firstRun.detachedQuestionRefsPreserved).toBe(1);

    // Re-running migration must be strictly idempotent
    const secondRun = await migrateProgressAndQuizzes({
      mongoDb: mongoose.connection.db,
      pool,
      logger: null,
    });
    expect(secondRun.verified).toBe(true);
    expect(secondRun.inserted).toEqual({ lessonProgress: 0, quizAttempts: 0 });
    expect(secondRun.skipped).toEqual({ lessonProgress: 1, quizAttempts: 2 });

    // Original MongoDB source documents remain untouched
    expect(await LessonProgress.countDocuments()).toBe(1);
    expect(await QuizAttempt.countDocuments()).toBe(2);

    // Verify PostgreSQL records, UUIDs & snapshot values
    const pgProg = await progressRepository.findByLegacyMongoId(mongoProg.id);
    expect(isValidUuid(pgProg.id)).toBe(true);
    expect(pgProg.completedResourceIds).toEqual([mongoRes.id]);
    expect(new Date(pgProg.completedAt).toISOString()).toBe(historicalCompletedAt.toISOString());

    const pgAttemptLive = await quizAttemptRepository.findByLegacyMongoId(mongoAttemptWithLiveQ.id);
    expect(pgAttemptLive.questionResults[0]).toMatchObject({
      questionText: 'Initial Raft leader election term rule?',
      options: ['Highest term wins', 'Lowest ID wins', 'Random server wins', 'Client chooses'],
    });

    const pgAttemptDeleted = await quizAttemptRepository.findByLegacyMongoId(mongoAttemptDeletedQ.id);
    expect(pgAttemptDeleted.topicId).toBeNull();
    expect(pgAttemptDeleted.originalTopicId).toBe(String(deletedLegacyTopicId));
    expect(pgAttemptDeleted.questionResults[0]).toMatchObject({
      questionId: null,
      originalQuestionId: String(deletedLegacyQuestionId),
      questionText: null,
      options: null,
    });

    // Mutating the live PostgreSQL question must NEVER alter the historical attempt snapshot via REST or GraphQL
    const adminAgent = request.agent(app);
    await adminAgent.post('/api/auth/login').send({
      username: mongoAdmin.username,
      password: 'Pass@1234',
    });
    const editQuestionRes = await adminAgent.put(`/api/questions/${mongoQ1.id}`).send({
      subjectId: mongoSub.id,
      topicId: mongoTopic.id,
      question: 'Edited live Raft question?',
      options: ['New A', 'New B', 'New C', 'New D'],
      correctAnswer: 1,
    });
    expect(editQuestionRes.status).toBe(200);

    const studentAgent = request.agent(app);
    await studentAgent.post('/api/auth/login').send({
      username: mongoStudent.username,
      password: 'Pass@1234',
    });

    const restAttemptRes = await studentAgent.get(`/api/quiz-attempts/${mongoAttemptWithLiveQ.id}`);
    expect(restAttemptRes.status).toBe(200);
    expect(restAttemptRes.body.questionResults[0]).toMatchObject({
      question: 'Initial Raft leader election term rule?',
      options: ['Highest term wins', 'Lowest ID wins', 'Random server wins', 'Client chooses'],
    });

    const restDeletedAttemptRes = await studentAgent.get(`/api/quiz-attempts/${mongoAttemptDeletedQ.id}`);
    expect(restDeletedAttemptRes.status).toBe(200);
    expect(restDeletedAttemptRes.body.questionResults[0].question).toBeNull();
    expect(restDeletedAttemptRes.body.questionResults[0].options).toBeNull();

    const gqlRes = await studentAgent.post('/api/graphql').send({
      query: `{
        studentWorkspace {
          questions { id question options }
          attempts {
            id
            questionResults { questionId question options }
          }
        }
      }`,
    });
    expect(gqlRes.status).toBe(200);
    const liveWorkspaceAttempt = gqlRes.body.data.studentWorkspace.attempts.find(
      (a) => a.id === mongoAttemptWithLiveQ.id
    );
    expect(liveWorkspaceAttempt.questionResults[0]).toMatchObject({
      questionId: mongoQ1.id,
      question: 'Initial Raft leader election term rule?',
      options: ['Highest term wins', 'Lowest ID wins', 'Random server wins', 'Client chooses'],
    });
  });

  it('aborts migration atomically with zero PostgreSQL writes when orphaned progress records exist', async () => {
    await mongoose.connection.db.collection('lessonprogresses').insertOne({
      studentId: new mongoose.Types.ObjectId(),
      enrollmentId: new mongoose.Types.ObjectId(),
      subjectId: new mongoose.Types.ObjectId(),
      topicId: new mongoose.Types.ObjectId(),
      completed: false,
    });

    await expect(
      migrateProgressAndQuizzes({
        mongoDb: mongoose.connection.db,
        pool: getPgPool(),
        logger: null,
      })
    ).rejects.toThrow(/Progress\/Quiz migration aborted/);

    expect(await progressRepository.countAll()).toBe(0);
    expect(await quizAttemptRepository.countAll()).toBe(0);
  });
});
