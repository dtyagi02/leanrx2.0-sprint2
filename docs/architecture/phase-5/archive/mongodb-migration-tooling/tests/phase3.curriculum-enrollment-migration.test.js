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
import { enrollmentRepository } from '../src/modules/enrollments/enrollment.repository.js';
import { LessonProgress } from '../src/modules/progress/lessonProgress.model.js';
import { Question } from '../src/modules/questions/question.model.js';
import { QUIZ_TYPES, QuizAttempt } from '../src/modules/quizzes/quizAttempt.model.js';
import { Resource } from '../src/modules/resources/resource.model.js';
import { Subject } from '../src/modules/subjects/subject.model.js';
import { subjectRepository } from '../src/modules/subjects/subject.repository.js';
import { Topic } from '../src/modules/topics/topic.model.js';
import { topicRepository } from '../src/modules/topics/topic.repository.js';
import { isValidUuid } from '../src/utils/uuid.js';
import { clearPgUsers, ensurePgIdentityTestSchema } from './helpers/pgIdentityTestHelper.js';
import { startTestReplicaSet } from './helpers/replicaSetHelper.js';

describe('Phase 3: Curriculum & Enrollment Backfill and Cross-Database Compatibility', () => {
  let replicaSet;
  let app;

  beforeAll(async () => {
    replicaSet = await startTestReplicaSet({
      port: 27024,
      dbName: 'learnx_test_phase3_migration_compat',
    });
    await connectDatabase(replicaSet.uri, { requireTransactions: true });
    await ensurePgIdentityTestSchema();
    app = createApp();
  }, 60000);

  afterAll(async () => {
    if (mongoose.connection.readyState === 1 && mongoose.connection.db) {
      await mongoose.connection.db.dropDatabase();
    }
    await disconnectDatabase();
    if (replicaSet) await replicaSet.stop();
    await closePgPool();
  }, 30000);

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

  it('migrates curriculum + enrollments idempotently, preserves ObjectId & UUID links, and keeps historical MongoDB progress & quiz attempts intact', async () => {
    const passwordHash = await bcrypt.hash('Pass@1234', 10);
    const mongoStudent = await User.create({
      username: 'mig_student',
      name: 'Migration Student',
      passwordHash,
      role: ROLES.STUDENT,
    });
    const mongoAdmin = await User.create({
      username: 'mig_admin',
      name: 'Migration Admin',
      passwordHash,
      role: ROLES.ADMIN,
    });

    const mongoSub = await Subject.create({
      name: 'Database Internals',
      description: 'Storage and Indexing',
      difficulty: 'Intermediate',
    });
    const mongoT1 = await Topic.create({
      subjectId: mongoSub._id,
      name: 'B-Trees',
      order: 1,
      prerequisites: 'None',
    });
    const mongoT2 = await Topic.create({
      subjectId: mongoSub._id,
      name: 'MVCC',
      order: 2,
      prerequisites: 'B-Trees',
    });
    const mongoR1 = await Resource.create({
      topicId: mongoT1._id,
      title: 'B-Tree Notes',
      type: 'Article',
      url: 'https://learnx.test/btrees',
    });
    const mongoQ1 = await Question.create({
      subjectId: mongoSub._id,
      topicId: mongoT1._id,
      question: 'Why use balanced search trees on disk?',
      options: ['Reduce seeks', 'Use more RAM', 'Avoid sorting', 'Skip indexes'],
      correctAnswer: 0,
      explanation: 'Balanced trees keep page depth small.',
      difficulty: 'Medium',
    });

    const mongoEnroll = await Enrollment.create({
      studentId: mongoStudent._id,
      subjectId: mongoSub._id,
      status: ENROLLMENT_STATUSES.IN_PROGRESS,
    });

    // Existing historical MongoDB progress & quiz attempt created BEFORE Phase 3 migration
    await LessonProgress.create({
      studentId: mongoStudent._id,
      enrollmentId: mongoEnroll._id,
      subjectId: mongoSub._id,
      topicId: mongoT1._id,
      completedResourceIds: [mongoR1._id],
      completed: true,
      completedAt: new Date(),
      bestQuizScore: 100,
      lastQuizScore: 100,
      quizPassed: true,
      lastQuizAt: new Date(),
    });
    await QuizAttempt.create({
      studentId: mongoStudent._id,
      subjectId: mongoSub._id,
      topicId: mongoT1._id,
      quizType: QUIZ_TYPES.TOPIC,
      score: 100,
      total: 1,
      correctCount: 1,
      incorrectCount: 0,
      topicScores: [{ topicId: mongoT1._id, correct: 1, total: 1, score: 100 }],
      questionResults: [
        {
          questionId: mongoQ1._id,
          subjectId: mongoSub._id,
          topicId: mongoT1._id,
          selectedAnswer: 0,
          correctAnswer: 0,
          correct: true,
          explanation: 'Balanced trees keep page depth small.',
        },
      ],
    });

    const pool = getPgPool();
    await migrateUsers({ mongoDb: mongoose.connection.db, pool, logger: null });
    const summary1 = await migrateCurriculumAndEnrollments({
      mongoDb: mongoose.connection.db,
      pool,
      logger: null,
    });
    const pgSummary = await migrateProgressAndQuizzes({
      mongoDb: mongoose.connection.db,
      pool,
      logger: null,
    });
    expect(pgSummary.verified).toBe(true);
    expect(pgSummary.inserted).toEqual({ lessonProgress: 1, quizAttempts: 1 });

    expect(summary1).toMatchObject({
      sourceCounts: { subjects: 1, topics: 2, questions: 1, resources: 1, enrollments: 1 },
      destinationCountsAfter: { subjects: 1, topics: 2, questions: 1, resources: 1, enrollments: 1 },
      inserted: {
        subjects: 1,
        topics: 2,
        topicPrerequisites: 1,
        questions: 1,
        resources: 1,
        enrollments: 1,
      },
      rejectedCount: 0,
      verified: true,
    });

    // Source Mongo documents remain preserved (not deleted)
    expect(await Subject.countDocuments()).toBe(1);
    expect(await Enrollment.countDocuments()).toBe(1);

    // PostgreSQL FK & UUID verification
    const pgSub = await subjectRepository.findByLegacyMongoId(mongoSub.id);
    const pgT1 = await topicRepository.findByLegacyMongoId(mongoT1.id);
    const pgT2 = await topicRepository.findByLegacyMongoId(mongoT2.id);
    const pgEnroll = await enrollmentRepository.findByLegacyMongoId(mongoEnroll.id);
    expect(isValidUuid(pgSub.id)).toBe(true);
    expect(pgEnroll.subjectId).toBe(pgSub.id);
    expect(await topicRepository.getPrerequisiteTopicIds(pgT2.id)).toEqual([pgT1.id]);

    // Idempotent rerun inserts 0 duplicates
    const summary2 = await migrateCurriculumAndEnrollments({
      mongoDb: mongoose.connection.db,
      pool,
      logger: null,
    });
    expect(summary2.inserted).toEqual({
      subjects: 0,
      topics: 0,
      topicPrerequisites: 1,
      questions: 0,
      resources: 0,
      enrollments: 0,
    });
    expect(summary2.skipped).toEqual({
      subjects: 1,
      topics: 2,
      questions: 1,
      resources: 1,
      enrollments: 1,
    });

    // Cross-DB verification via live REST + GraphQL endpoints
    const studentAgent = request.agent(app);
    await studentAgent.post('/api/auth/login').send({
      username: mongoStudent.username,
      password: 'Pass@1234',
    });

    const progRes = await studentAgent.get('/api/progress');
    expect(progRes.status).toBe(200);
    expect(progRes.body.enrollments[0]).toMatchObject({
      subjectId: mongoSub.id,
      completedTopicsCount: 1,
      totalTopicsCount: 2,
      progressPercent: 50,
    });

    const gqlRes = await studentAgent.post('/api/graphql').send({
      query: `{
        studentWorkspace {
          subjects { id name }
          enrollments { id subjectId progressPercent }
          topics { id name prerequisites }
          questions { id question }
          resources { id title }
          progress { topicId completed completedResourceIds }
          attempts { id score }
          analytics {
            quizStats { totalQuizzesAttempted averageQuizScore }
            mastery {
              strongTopics { id name }
              notStartedTopics { id name }
            }
          }
        }
      }`,
    });
    expect(gqlRes.status).toBe(200);
    const ws = gqlRes.body.data.studentWorkspace;
    expect(ws.subjects).toHaveLength(1);
    expect(ws.enrollments[0].subjectId).toBe(mongoSub.id);
    expect(ws.topics).toHaveLength(2);
    expect(ws.questions[0].correctAnswer).toBeUndefined();
    expect(ws.progress[0].completed).toBe(true);
    expect(ws.attempts).toHaveLength(1);
    expect(ws.analytics.quizStats.totalQuizzesAttempted).toBe(1);

    // Updating or deleting curriculum topic in PostgreSQL preserves historical QuizAttempt snapshot
    const adminAgent = request.agent(app);
    await adminAgent.post('/api/auth/login').send({
      username: mongoAdmin.username,
      password: 'Pass@1234',
    });
    const delTopic = await adminAgent.delete(`/api/topics/${mongoT1.id}`);
    expect(delTopic.status).toBe(204);

    const attemptsAfterDelete = await studentAgent.get('/api/quiz-attempts');
    expect(attemptsAfterDelete.status).toBe(200);
    expect(attemptsAfterDelete.body).toHaveLength(1);
    expect(attemptsAfterDelete.body[0].questionResults[0].explanation).toBe(
      'Balanced trees keep page depth small.'
    );
  });

  it('aborts migration cleanly with zero PostgreSQL writes when orphaned or malformed curriculum/enrollment rows exist', async () => {
    const missingSubjectId = new mongoose.Types.ObjectId();
    await mongoose.connection.db.collection('subjects').insertOne({
      name: 'Valid Subject Only',
      description: 'Should roll back / not start',
      difficulty: 'Beginner',
    });
    await mongoose.connection.db.collection('topics').insertOne({
      subjectId: missingSubjectId,
      name: 'Orphaned Topic',
      order: 1,
    });

    await expect(
      migrateCurriculumAndEnrollments({
        mongoDb: mongoose.connection.db,
        pool: getPgPool(),
        logger: null,
      })
    ).rejects.toThrow(/Curriculum\/Enrollment migration aborted/);

    expect(await subjectRepository.countAll()).toBe(0);
    expect(await topicRepository.countAll()).toBe(0);
  });
});
