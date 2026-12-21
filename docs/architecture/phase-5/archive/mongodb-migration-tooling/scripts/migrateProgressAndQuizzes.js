import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import pg from 'pg';
import { connectDatabase, disconnectDatabase } from '../../config/database.js';
import { env } from '../../config/env.js';
import { buildPostgresPoolConfig, buildTestPostgresPoolConfig } from '../../config/postgres.js';
import { enrollmentRepository } from '../../modules/enrollments/enrollment.repository.js';
import { identityRepository } from '../../modules/identity/identity.repository.js';
import { progressRepository } from '../../modules/progress/progress.repository.js';
import { questionRepository } from '../../modules/questions/question.repository.js';
import { QUIZ_TYPES } from '../../modules/quizzes/quizAttempt.model.js';
import { quizAttemptRepository } from '../../modules/quizzes/quizAttempt.repository.js';
import { resourceRepository } from '../../modules/resources/resource.repository.js';
import { subjectRepository } from '../../modules/subjects/subject.repository.js';
import { topicRepository } from '../../modules/topics/topic.repository.js';
import { isValidObjectId } from '../../utils/objectId.js';
import { withPgTransaction } from '../../utils/postgresTransaction.js';
import { isValidUuid } from '../../utils/uuid.js';

const { Pool } = pg;
const VALID_QUIZ_TYPES = new Set(Object.values(QUIZ_TYPES));

function toDate(value, fallback = new Date()) {
  if (!value) return fallback;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Pre-validates MongoDB `lessonprogresses` and `quizattempts` documents,
 * resolves PostgreSQL user/enrollment/curriculum foreign keys, and flags
 * any missing/orphaned/duplicate records prior to writing to PostgreSQL.
 */
export async function validateSourceProgressAndQuizzes({ mongoDb, pgExecutor }) {
  const [rawProgressDocs, rawAttemptDocs] = await Promise.all([
    mongoDb.collection('lessonprogresses').find({}).sort({ createdAt: 1, _id: 1 }).toArray(),
    mongoDb.collection('quizattempts').find({}).sort({ date: 1, _id: 1 }).toArray(),
  ]);

  // Load PostgreSQL reference lookup maps
  const [pgSubjectsRes, pgTopics, pgResources, pgQuestions] = await Promise.all([
    subjectRepository.list({}, { executor: pgExecutor }),
    topicRepository.list({}, { executor: pgExecutor }),
    resourceRepository.list({}, { executor: pgExecutor }),
    questionRepository.list({}, { includeAnswerFields: true, executor: pgExecutor }),
  ]);

  const subjectByLegacyId = new Map(
    pgSubjectsRes.items.filter((s) => s.legacyMongoId).map((s) => [s.legacyMongoId, s])
  );
  const topicByLegacyId = new Map(
    pgTopics.filter((t) => t.legacyMongoId).map((t) => [t.legacyMongoId, t])
  );
  const resourceByLegacyId = new Map(
    pgResources.filter((r) => r.legacyMongoId).map((r) => [r.legacyMongoId, r])
  );
  const questionByLegacyId = new Map(
    pgQuestions.filter((q) => q.legacyMongoId).map((q) => [q.legacyMongoId, q])
  );

  const studentLegacyIds = [
    ...new Set(
      [...rawProgressDocs, ...rawAttemptDocs]
        .map((d) => String(d?.studentId || ''))
        .filter(isValidObjectId)
    ),
  ];
  const pgUsers = await identityRepository.findManyByLegacyMongoIds(studentLegacyIds, {
    executor: pgExecutor,
  });
  const userByLegacyId = new Map(pgUsers.map((u) => [u.legacyMongoId, u]));

  const rejected = [];
  const validProgress = [];
  const seenStudentTopicPairs = new Set();
  const staleResourceIdsSkipped = [];

  for (const doc of rawProgressDocs) {
    const legacyMongoId = doc?._id == null ? '' : String(doc._id);
    const studentLegacyId = doc?.studentId == null ? '' : String(doc.studentId);
    const enrollmentLegacyId = doc?.enrollmentId == null ? '' : String(doc.enrollmentId);
    const subjectLegacyId = doc?.subjectId == null ? '' : String(doc.subjectId);
    const topicLegacyId = doc?.topicId == null ? '' : String(doc.topicId);
    const completed = Boolean(doc?.completed ?? false);
    const completedAt = doc?.completedAt ? toDate(doc.completedAt) : null;
    const lastAccessedAt = toDate(doc?.lastAccessedAt || doc?.updatedAt || doc?.createdAt);
    const bestQuizScore =
      doc?.bestQuizScore === undefined || doc?.bestQuizScore === null
        ? null
        : Number(doc.bestQuizScore);
    const lastQuizScore =
      doc?.lastQuizScore === undefined || doc?.lastQuizScore === null
        ? null
        : Number(doc.lastQuizScore);
    const quizPassed = Boolean(doc?.quizPassed ?? false);
    const lastQuizAt = doc?.lastQuizAt ? toDate(doc.lastQuizAt) : null;
    const createdAt = toDate(doc?.createdAt);
    const updatedAt = toDate(doc?.updatedAt, createdAt || new Date());

    const reasons = [];
    if (!isValidObjectId(legacyMongoId)) reasons.push('invalid or missing _id');

    const student = isValidObjectId(studentLegacyId) ? userByLegacyId.get(studentLegacyId) : null;
    if (!student) reasons.push(`unmapped studentId "${studentLegacyId}"`);

    const subject = isValidObjectId(subjectLegacyId) ? subjectByLegacyId.get(subjectLegacyId) : null;
    if (!subject) reasons.push(`unmapped subjectId "${subjectLegacyId}"`);

    const topic = isValidObjectId(topicLegacyId) ? topicByLegacyId.get(topicLegacyId) : null;
    if (!topic) {
      reasons.push(`orphaned topicId "${topicLegacyId}"`);
    } else if (subject && topic.subjectId !== subject.id) {
      reasons.push(`topic "${topicLegacyId}" does not belong to subject "${subjectLegacyId}"`);
    }

    let enrollment = null;
    if (isValidObjectId(enrollmentLegacyId)) {
      enrollment = await enrollmentRepository.findByLegacyMongoId(enrollmentLegacyId, {
        executor: pgExecutor,
      });
    }
    if (!enrollment && student && subject) {
      enrollment = await enrollmentRepository.findByStudentAndSubject(student.id, subject.id, {
        executor: pgExecutor,
      });
    }
    if (!enrollment) {
      reasons.push(`unmapped enrollmentId "${enrollmentLegacyId}"`);
    } else if (
      (student && enrollment.studentId !== student.id) ||
      (subject && enrollment.subjectId !== subject.id)
    ) {
      reasons.push('enrollment does not match student and subject');
    }

    if (
      bestQuizScore !== null &&
      (!Number.isInteger(bestQuizScore) || bestQuizScore < 0 || bestQuizScore > 100)
    ) {
      reasons.push('invalid bestQuizScore');
    }
    if (
      lastQuizScore !== null &&
      (!Number.isInteger(lastQuizScore) || lastQuizScore < 0 || lastQuizScore > 100)
    ) {
      reasons.push('invalid lastQuizScore');
    }
    if (!lastAccessedAt || !createdAt || !updatedAt || (doc?.completedAt && !completedAt) || (doc?.lastQuizAt && !lastQuizAt)) {
      reasons.push('invalid timestamps');
    }

    const pairKey = `${studentLegacyId}::${topicLegacyId}`;
    if (studentLegacyId && topicLegacyId && seenStudentTopicPairs.has(pairKey)) {
      reasons.push(`duplicate progress for student "${studentLegacyId}" and topic "${topicLegacyId}"`);
    }

    if (reasons.length > 0) {
      rejected.push({ domain: 'lesson_progress', legacyMongoId: legacyMongoId || null, reasons });
      continue;
    }

    seenStudentTopicPairs.add(pairKey);

    // Resolve valid completedResourceIds belonging to this topic; drop stale deleted IDs matching progress.service semantics
    const completedResourcePgIds = [];
    for (const rawResId of doc?.completedResourceIds || []) {
      const resIdStr = String(rawResId);
      const resource = isValidObjectId(resIdStr) ? resourceByLegacyId.get(resIdStr) : null;
      if (!resource || resource.topicId !== topic.id) {
        staleResourceIdsSkipped.push({
          progressLegacyMongoId: legacyMongoId,
          resourceId: resIdStr,
        });
        continue;
      }
      if (!completedResourcePgIds.includes(resource.id)) {
        completedResourcePgIds.push(resource.id);
      }
    }

    validProgress.push({
      legacyMongoId,
      studentId: student.id,
      enrollmentId: enrollment.id,
      subjectId: subject.id,
      topicId: topic.id,
      completedResourcePgIds,
      completed,
      completedAt,
      lastAccessedAt,
      bestQuizScore,
      lastQuizScore,
      quizPassed,
      lastQuizAt,
      createdAt,
      updatedAt,
    });
  }

  const validAttempts = [];
  let detachedTopicRefsPreserved = 0;
  let detachedQuestionRefsPreserved = 0;

  for (const doc of rawAttemptDocs) {
    const legacyMongoId = doc?._id == null ? '' : String(doc._id);
    const studentLegacyId = doc?.studentId == null ? '' : String(doc.studentId);
    const subjectLegacyId = doc?.subjectId == null ? '' : String(doc.subjectId);
    const rawTopicId = doc?.topicId == null ? null : String(doc.topicId);
    const quizType = doc?.quizType;
    const score = Number(doc?.score);
    const total = Number(doc?.total);
    const correctCount = Number(doc?.correctCount);
    const incorrectCount = Number(doc?.incorrectCount);
    const attemptedAt = toDate(doc?.date || doc?.createdAt);
    const createdAt = toDate(doc?.createdAt, attemptedAt || new Date());
    const updatedAt = toDate(doc?.updatedAt, createdAt || new Date());

    const reasons = [];
    if (!isValidObjectId(legacyMongoId)) reasons.push('invalid or missing _id');

    const student = isValidObjectId(studentLegacyId) ? userByLegacyId.get(studentLegacyId) : null;
    if (!student) reasons.push(`unmapped studentId "${studentLegacyId}"`);

    const subject = isValidObjectId(subjectLegacyId) ? subjectByLegacyId.get(subjectLegacyId) : null;
    if (!subject) reasons.push(`unmapped subjectId "${subjectLegacyId}"`);

    if (!VALID_QUIZ_TYPES.has(quizType)) {
      reasons.push(`invalid quizType "${String(quizType)}"`);
    }
    if (!Number.isInteger(score) || score < 0 || score > 100) reasons.push('invalid score');
    if (!Number.isInteger(total) || total < 1) reasons.push('invalid total');
    if (!Number.isInteger(correctCount) || correctCount < 0) reasons.push('invalid correctCount');
    if (!Number.isInteger(incorrectCount) || incorrectCount < 0) reasons.push('invalid incorrectCount');
    if (!attemptedAt || !createdAt || !updatedAt) reasons.push('invalid timestamps');

    let topicPgId = null;
    let originalTopicId = null;
    if (quizType === QUIZ_TYPES.TOPIC) {
      if (!isValidObjectId(rawTopicId)) {
        reasons.push('TOPIC attempt requires valid ObjectId topicId');
      } else {
        originalTopicId = rawTopicId;
        const activeTopic = topicByLegacyId.get(rawTopicId);
        if (activeTopic && subject && activeTopic.subjectId === subject.id) {
          topicPgId = activeTopic.id;
        } else {
          detachedTopicRefsPreserved += 1;
        }
      }
    } else if (quizType === QUIZ_TYPES.SUBJECT && rawTopicId !== null) {
      reasons.push('SUBJECT attempt must not have non-null topicId');
    }

    const rawTopicScores = Array.isArray(doc?.topicScores) ? doc.topicScores : [];
    const rawQuestionResults = Array.isArray(doc?.questionResults) ? doc.questionResults : [];
    if (rawTopicScores.length === 0) reasons.push('topicScores must not be empty');
    if (rawQuestionResults.length === 0) reasons.push('questionResults must not be empty');

    const mappedTopicScores = [];
    for (const ts of rawTopicScores) {
      const tsTopicLegacyId = ts?.topicId == null ? '' : String(ts.topicId);
      const tsCorrect = Number(ts?.correct);
      const tsTotal = Number(ts?.total);
      const tsScore = Number(ts?.score);
      if (!isValidObjectId(tsTopicLegacyId)) {
        reasons.push(`invalid topicScores[].topicId "${tsTopicLegacyId}"`);
        continue;
      }
      if (
        !Number.isInteger(tsCorrect) ||
        tsCorrect < 0 ||
        !Number.isInteger(tsTotal) ||
        tsTotal < 1 ||
        !Number.isInteger(tsScore) ||
        tsScore < 0 ||
        tsScore > 100
      ) {
        reasons.push('invalid topicScores[] counts/score');
        continue;
      }
      const activeTsTopic = topicByLegacyId.get(tsTopicLegacyId);
      mappedTopicScores.push({
        topicId: activeTsTopic && subject && activeTsTopic.subjectId === subject.id ? activeTsTopic.id : null,
        originalTopicId: tsTopicLegacyId,
        correct: tsCorrect,
        total: tsTotal,
        score: tsScore,
      });
    }

    const mappedQuestionResults = [];
    for (const qr of rawQuestionResults) {
      const qrQuestionLegacyId = qr?.questionId == null ? '' : String(qr.questionId);
      const qrTopicLegacyId = qr?.topicId == null ? '' : String(qr.topicId);
      const selectedAnswer = Number(qr?.selectedAnswer);
      const correctAnswer = Number(qr?.correctAnswer);
      const isCorrect = Boolean(qr?.correct);
      const explanation = typeof qr?.explanation === 'string' ? qr.explanation : '';

      if (!isValidObjectId(qrQuestionLegacyId) || !isValidObjectId(qrTopicLegacyId)) {
        reasons.push('invalid questionResults[] questionId/topicId');
        continue;
      }
      if (!Number.isInteger(selectedAnswer) || selectedAnswer < -1 || selectedAnswer > 3) {
        reasons.push('invalid questionResults[].selectedAnswer');
        continue;
      }
      if (!Number.isInteger(correctAnswer) || correctAnswer < 0 || correctAnswer > 3) {
        reasons.push('invalid questionResults[].correctAnswer');
        continue;
      }

      const activeTopic = topicByLegacyId.get(qrTopicLegacyId);
      const resolvedTopicPgId =
        activeTopic && subject && activeTopic.subjectId === subject.id ? activeTopic.id : null;
      const activeQuestion = questionByLegacyId.get(qrQuestionLegacyId);
      const resolvedQuestionPgId =
        activeQuestion && subject && activeQuestion.subjectId === subject.id ? activeQuestion.id : null;

      if (!resolvedQuestionPgId) {
        detachedQuestionRefsPreserved += 1;
      }

      // Preserve existing question snapshot from PostgreSQL question if available;
      // otherwise retain null without fabricating missing historical text/options.
      const questionText =
        typeof qr?.question === 'string' && qr.question.trim() !== ''
          ? qr.question.trim()
          : activeQuestion?.question ?? null;
      const options =
        Array.isArray(qr?.options) && qr.options.length === 4
          ? qr.options.map((o) => String(o))
          : activeQuestion?.options ?? null;

      mappedQuestionResults.push({
        questionId: resolvedQuestionPgId,
        originalQuestionId: qrQuestionLegacyId,
        topicId: resolvedTopicPgId,
        originalTopicId: qrTopicLegacyId,
        questionText,
        options,
        selectedAnswer,
        correctAnswer,
        correct: isCorrect,
        explanation,
      });
    }

    if (reasons.length > 0) {
      rejected.push({ domain: 'quiz_attempts', legacyMongoId: legacyMongoId || null, reasons });
      continue;
    }

    validAttempts.push({
      legacyMongoId,
      studentId: student.id,
      subjectId: subject.id,
      topicId: topicPgId,
      originalTopicId,
      quizType,
      score,
      total,
      correctCount,
      incorrectCount,
      attemptedAt,
      createdAt,
      updatedAt,
      topicScores: mappedTopicScores,
      questionResults: mappedQuestionResults,
    });
  }

  return {
    sourceCounts: {
      lessonProgress: rawProgressDocs.length,
      quizAttempts: rawAttemptDocs.length,
    },
    validProgress,
    validAttempts,
    staleResourceIdsSkipped,
    detachedTopicRefsPreserved,
    detachedQuestionRefsPreserved,
    rejected,
  };
}

async function verifyMigratedProgressAndQuizzes({ validProgress, validAttempts }, { executor }) {
  const mismatches = [];

  for (const src of validProgress) {
    const row = await progressRepository.findByLegacyMongoId(src.legacyMongoId, { executor });
    if (
      !row ||
      !isValidUuid(row.id) ||
      row.studentId !== src.studentId ||
      row.enrollmentId !== src.enrollmentId ||
      row.subjectId !== src.subjectId ||
      row.topicId !== src.topicId ||
      row.completed !== src.completed ||
      row.bestQuizScore !== src.bestQuizScore ||
      row.completedResourcePgIds.length !== src.completedResourcePgIds.length
    ) {
      mismatches.push({
        domain: 'lesson_progress',
        legacyMongoId: src.legacyMongoId,
        reason: 'field/FK/resource completion mismatch',
      });
    }
  }

  for (const src of validAttempts) {
    const row = await quizAttemptRepository.findByLegacyMongoId(src.legacyMongoId, { executor });
    if (
      !row ||
      !isValidUuid(row.id) ||
      row.studentId !== src.studentId ||
      row.subjectId !== src.subjectId ||
      row.quizType !== src.quizType ||
      row.score !== src.score ||
      row.total !== src.total ||
      row.correctCount !== src.correctCount ||
      row.incorrectCount !== src.incorrectCount ||
      row.topicScores.length !== src.topicScores.length ||
      row.questionResults.length !== src.questionResults.length
    ) {
      mismatches.push({
        domain: 'quiz_attempts',
        legacyMongoId: src.legacyMongoId,
        reason: 'field/child count/FK mismatch',
      });
    }
  }

  return {
    verified: mismatches.length === 0,
    verifiedCounts: {
      lessonProgress: validProgress.length,
      quizAttempts: validAttempts.length,
    },
    mismatches,
  };
}

/**
 * Repeatable MongoDB -> PostgreSQL migration for LessonProgress and QuizAttempt.
 * Executes inside a PostgreSQL transaction without altering MongoDB documents.
 */
export async function migrateProgressAndQuizzes({
  mongoDb = mongoose.connection.db,
  pool,
  logger = console,
} = {}) {
  if (!mongoDb) {
    throw new Error('MongoDB connection is required to backfill LessonProgress and QuizAttempt');
  }
  if (!pool) {
    throw new Error('PostgreSQL pool is required to backfill LessonProgress and QuizAttempt');
  }

  const destinationCountsBefore = {
    lessonProgress: await progressRepository.countAll({ executor: pool }),
    quizAttempts: await quizAttemptRepository.countAll({ executor: pool }),
  };

  const validated = await validateSourceProgressAndQuizzes({
    mongoDb,
    pgExecutor: pool,
  });

  if (validated.rejected.length > 0) {
    const err = new Error(
      `Progress/Quiz migration aborted: ${validated.rejected.length} invalid or orphaned source record(s) detected`
    );
    err.report = {
      sourceCounts: validated.sourceCounts,
      destinationCountsBefore,
      rejected: validated.rejected,
    };
    throw err;
  }

  const inserted = { lessonProgress: 0, quizAttempts: 0 };
  const skipped = { lessonProgress: 0, quizAttempts: 0 };
  let verification;

  await withPgTransaction(
    async (client) => {
      for (const prog of validated.validProgress) {
        const res = await progressRepository.insertBackfilled(prog, { executor: client });
        if (res.status === 'inserted') inserted.lessonProgress += 1;
        else skipped.lessonProgress += 1;
      }

      for (const attempt of validated.validAttempts) {
        const res = await quizAttemptRepository.insertBackfilled(attempt, { executor: client });
        if (res.status === 'inserted') inserted.quizAttempts += 1;
        else skipped.quizAttempts += 1;
      }

      verification = await verifyMigratedProgressAndQuizzes(validated, { executor: client });
      if (!verification.verified) {
        const err = new Error(
          `Post-backfill verification failed with ${verification.mismatches.length} mismatch(es)`
        );
        err.report = {
          sourceCounts: validated.sourceCounts,
          mismatches: verification.mismatches,
        };
        throw err;
      }
    },
    { pool }
  );

  const destinationCountsAfter = {
    lessonProgress: await progressRepository.countAll({ executor: pool }),
    quizAttempts: await quizAttemptRepository.countAll({ executor: pool }),
  };

  const summary = {
    sourceCounts: validated.sourceCounts,
    destinationCountsBefore,
    destinationCountsAfter,
    inserted,
    skipped,
    rejectedCount: 0,
    staleResourceIdsSkippedCount: validated.staleResourceIdsSkipped.length,
    detachedTopicRefsPreserved: validated.detachedTopicRefsPreserved,
    detachedQuestionRefsPreserved: validated.detachedQuestionRefsPreserved,
    verified: verification.verified,
    verifiedCounts: verification.verifiedCounts,
  };

  logger?.info?.('[migrateProgressAndQuizzes] Summary:', summary);
  return summary;
}

async function runCli() {
  const args = process.argv.slice(2);
  const useTestDatabase = args.includes('--test');
  const poolConfig = useTestDatabase ? buildTestPostgresPoolConfig() : buildPostgresPoolConfig();
  const mongoUri = useTestDatabase ? process.env.MONGO_TEST_URI || env.MONGO_URI : env.MONGO_URI;

  const pool = new Pool(poolConfig);
  try {
    await connectDatabase(mongoUri, { requireTransactions: false });
    await migrateProgressAndQuizzes({
      mongoDb: mongoose.connection.db,
      pool,
      logger: console,
    });
  } finally {
    await pool.end().catch(() => {});
    await disconnectDatabase().catch(() => {});
  }
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  runCli().catch((err) => {
    console.error('[migrateProgressAndQuizzes] Failed:', err.message);
    if (err.report) {
      console.error('[migrateProgressAndQuizzes] Details:', JSON.stringify(err.report));
    }
    process.exit(1);
  });
}
