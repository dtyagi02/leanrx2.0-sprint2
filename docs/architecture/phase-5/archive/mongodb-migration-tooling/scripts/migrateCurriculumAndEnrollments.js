import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import pg from 'pg';
import { connectDatabase, disconnectDatabase } from '../../config/database.js';
import { env } from '../../config/env.js';
import { buildPostgresPoolConfig, buildTestPostgresPoolConfig } from '../../config/postgres.js';
import { ENROLLMENT_STATUSES } from '../../modules/enrollments/enrollment.model.js';
import { enrollmentRepository } from '../../modules/enrollments/enrollment.repository.js';
import { identityRepository } from '../../modules/identity/identity.repository.js';
import { QUESTION_DIFFICULTIES } from '../../modules/questions/question.model.js';
import { questionRepository } from '../../modules/questions/question.repository.js';
import { RESOURCE_TYPES } from '../../modules/resources/resource.model.js';
import { resourceRepository } from '../../modules/resources/resource.repository.js';
import { SUBJECT_DIFFICULTIES } from '../../modules/subjects/subject.model.js';
import { subjectRepository } from '../../modules/subjects/subject.repository.js';
import { topicRepository } from '../../modules/topics/topic.repository.js';
import { isValidObjectId } from '../../utils/objectId.js';
import { withPgTransaction } from '../../utils/postgresTransaction.js';
import { isValidUuid } from '../../utils/uuid.js';

const { Pool } = pg;

const VALID_SUBJECT_DIFFICULTIES = new Set(SUBJECT_DIFFICULTIES);
const VALID_QUESTION_DIFFICULTIES = new Set(QUESTION_DIFFICULTIES);
const VALID_RESOURCE_TYPES = new Set(RESOURCE_TYPES);
const VALID_ENROLLMENT_STATUSES = new Set(Object.values(ENROLLMENT_STATUSES));

function toDate(value, fallback = new Date()) {
  if (!value) return fallback;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Pre-validates MongoDB curriculum + enrollment source records and resolves
 * parent-child relationships & orphans before mutating PostgreSQL.
 */
export async function validateSourceCurriculumAndEnrollments({
  mongoDb,
  pgExecutor,
}) {
  const [rawSubjects, rawTopics, rawQuestions, rawResources, rawEnrollments] = await Promise.all([
    mongoDb.collection('subjects').find({}).sort({ createdAt: 1, _id: 1 }).toArray(),
    mongoDb.collection('topics').find({}).sort({ order: 1, createdAt: 1, _id: 1 }).toArray(),
    mongoDb.collection('questions').find({}).sort({ createdAt: 1, _id: 1 }).toArray(),
    mongoDb.collection('resources').find({}).sort({ createdAt: 1, _id: 1 }).toArray(),
    mongoDb.collection('enrollments').find({}).sort({ enrolledAt: 1, _id: 1 }).toArray(),
  ]);

  const rejected = [];

  // 1. Subjects
  const validSubjects = [];
  const subjectByLegacyId = new Map();
  const seenSubjectNames = new Set();

  for (const doc of rawSubjects) {
    const legacyMongoId = doc?._id == null ? '' : String(doc._id);
    const name = typeof doc?.name === 'string' ? doc.name.trim() : '';
    const description = typeof doc?.description === 'string' ? doc.description.trim() : '';
    const image = doc?.image ? String(doc.image).trim() : null;
    const difficulty = doc?.difficulty ?? null;
    const createdAt = toDate(doc?.createdAt);
    const updatedAt = toDate(doc?.updatedAt, createdAt || new Date());

    const reasons = [];
    if (!isValidObjectId(legacyMongoId)) reasons.push('invalid or missing _id');
    if (!name || name.length > 150) reasons.push('invalid subject name');
    if (description.length > 1000) reasons.push('description exceeds 1000 characters');
    if (difficulty !== null && !VALID_SUBJECT_DIFFICULTIES.has(difficulty)) {
      reasons.push(`invalid subject difficulty "${String(difficulty)}"`);
    }
    if (!createdAt || !updatedAt) reasons.push('invalid timestamps');

    const nameKey = name.toLowerCase();
    if (name && seenSubjectNames.has(nameKey)) {
      reasons.push(`duplicate case-insensitive subject name "${name}"`);
    }

    if (reasons.length > 0) {
      rejected.push({ domain: 'subjects', legacyMongoId: legacyMongoId || null, reasons });
      continue;
    }

    seenSubjectNames.add(nameKey);
    const record = {
      legacyMongoId,
      name,
      description,
      image,
      difficulty,
      createdAt,
      updatedAt,
    };
    validSubjects.push(record);
    subjectByLegacyId.set(legacyMongoId, record);
  }

  // 2. Topics
  const validTopics = [];
  const topicByLegacyId = new Map();
  const seenTopicNamesBySubject = new Set();

  for (const doc of rawTopics) {
    const legacyMongoId = doc?._id == null ? '' : String(doc._id);
    const subjectLegacyId = doc?.subjectId == null ? '' : String(doc.subjectId);
    const name = typeof doc?.name === 'string' ? doc.name.trim() : '';
    const description = typeof doc?.description === 'string' ? doc.description.trim() : '';
    const order = doc?.order === undefined || doc?.order === null ? 1 : Number(doc.order);
    const difficulty = doc?.difficulty ?? null;
    const estimatedMinutes =
      doc?.estimatedMinutes === undefined || doc?.estimatedMinutes === null
        ? null
        : Number(doc.estimatedMinutes);
    const prerequisites =
      typeof doc?.prerequisites === 'string' && doc.prerequisites.trim() !== ''
        ? doc.prerequisites.trim()
        : null;
    const createdAt = toDate(doc?.createdAt);
    const updatedAt = toDate(doc?.updatedAt, createdAt || new Date());

    const reasons = [];
    if (!isValidObjectId(legacyMongoId)) reasons.push('invalid or missing _id');
    if (!isValidObjectId(subjectLegacyId) || !subjectByLegacyId.has(subjectLegacyId)) {
      reasons.push(`orphaned subjectId "${subjectLegacyId}"`);
    }
    if (!name || name.length > 150) reasons.push('invalid topic name');
    if (description.length > 1000) reasons.push('description exceeds 1000 characters');
    if (!Number.isInteger(order) || order < 0) reasons.push('invalid order');
    if (difficulty !== null && !VALID_SUBJECT_DIFFICULTIES.has(difficulty)) {
      reasons.push(`invalid topic difficulty "${String(difficulty)}"`);
    }
    if (
      estimatedMinutes !== null &&
      (!Number.isInteger(estimatedMinutes) || estimatedMinutes < 1 || estimatedMinutes > 1440)
    ) {
      reasons.push('invalid estimatedMinutes');
    }
    if (prerequisites !== null && prerequisites.length > 500) {
      reasons.push('prerequisites exceed 500 characters');
    }
    if (!createdAt || !updatedAt) reasons.push('invalid timestamps');

    const nameKey = `${subjectLegacyId}::${name.toLowerCase()}`;
    if (name && subjectLegacyId && seenTopicNamesBySubject.has(nameKey)) {
      reasons.push(`duplicate topic "${name}" within subject "${subjectLegacyId}"`);
    }

    if (reasons.length > 0) {
      rejected.push({ domain: 'topics', legacyMongoId: legacyMongoId || null, reasons });
      continue;
    }

    seenTopicNamesBySubject.add(nameKey);
    const record = {
      legacyMongoId,
      subjectLegacyId,
      name,
      description,
      order,
      difficulty,
      estimatedMinutes,
      prerequisites,
      createdAt,
      updatedAt,
    };
    validTopics.push(record);
    topicByLegacyId.set(legacyMongoId, record);
  }

  // 3. Questions
  const validQuestions = [];
  for (const doc of rawQuestions) {
    const legacyMongoId = doc?._id == null ? '' : String(doc._id);
    const subjectLegacyId = doc?.subjectId == null ? '' : String(doc.subjectId);
    const topicLegacyId = doc?.topicId == null ? '' : String(doc.topicId);
    const questionText = typeof doc?.question === 'string' ? doc.question.trim() : '';
    const options = Array.isArray(doc?.options) ? doc.options.map((o) => String(o).trim()) : null;
    const correctAnswer = Number(doc?.correctAnswer);
    const explanation = typeof doc?.explanation === 'string' ? doc.explanation.trim() : '';
    const difficulty = doc?.difficulty ?? null;
    const createdAt = toDate(doc?.createdAt);
    const updatedAt = toDate(doc?.updatedAt, createdAt || new Date());

    const reasons = [];
    if (!isValidObjectId(legacyMongoId)) reasons.push('invalid or missing _id');
    if (!isValidObjectId(subjectLegacyId) || !subjectByLegacyId.has(subjectLegacyId)) {
      reasons.push(`orphaned subjectId "${subjectLegacyId}"`);
    }
    const topicRef = topicByLegacyId.get(topicLegacyId);
    if (!isValidObjectId(topicLegacyId) || !topicRef) {
      reasons.push(`orphaned topicId "${topicLegacyId}"`);
    } else if (topicRef.subjectLegacyId !== subjectLegacyId) {
      reasons.push(`question subjectId "${subjectLegacyId}" disagrees with topic subjectId "${topicRef.subjectLegacyId}"`);
    }
    if (!questionText || questionText.length > 1000) reasons.push('invalid question text');
    if (!options || options.length !== 4 || options.some((o) => !o)) {
      reasons.push('question must have 4 non-empty options');
    }
    if (!Number.isInteger(correctAnswer) || correctAnswer < 0 || correctAnswer > 3) {
      reasons.push('correctAnswer must be 0..3');
    }
    if (difficulty !== null && !VALID_QUESTION_DIFFICULTIES.has(difficulty)) {
      reasons.push(`invalid question difficulty "${String(difficulty)}"`);
    }
    if (!createdAt || !updatedAt) reasons.push('invalid timestamps');

    if (reasons.length > 0) {
      rejected.push({ domain: 'questions', legacyMongoId: legacyMongoId || null, reasons });
      continue;
    }

    validQuestions.push({
      legacyMongoId,
      subjectLegacyId,
      topicLegacyId,
      question: questionText,
      options,
      correctAnswer,
      explanation,
      difficulty,
      createdAt,
      updatedAt,
    });
  }

  // 4. Resources
  const validResources = [];
  const seenResourceTitlesByTopic = new Set();

  for (const doc of rawResources) {
    const legacyMongoId = doc?._id == null ? '' : String(doc._id);
    const topicLegacyId = doc?.topicId == null ? '' : String(doc.topicId);
    const title = typeof doc?.title === 'string' ? doc.title.trim() : '';
    const description = typeof doc?.description === 'string' ? doc.description.trim() : '';
    const type = doc?.type ?? null;
    const url = typeof doc?.url === 'string' ? doc.url.trim() : '';
    const estimatedMinutes =
      doc?.estimatedMinutes === undefined || doc?.estimatedMinutes === null
        ? null
        : Number(doc.estimatedMinutes);
    const createdAt = toDate(doc?.createdAt);
    const updatedAt = toDate(doc?.updatedAt, createdAt || new Date());

    const reasons = [];
    if (!isValidObjectId(legacyMongoId)) reasons.push('invalid or missing _id');
    if (!isValidObjectId(topicLegacyId) || !topicByLegacyId.has(topicLegacyId)) {
      reasons.push(`orphaned topicId "${topicLegacyId}"`);
    }
    if (!title || title.length > 200) reasons.push('invalid resource title');
    if (type !== null && !VALID_RESOURCE_TYPES.has(type)) {
      reasons.push(`invalid resource type "${String(type)}"`);
    }
    if (!url || url.length > 2000) reasons.push('invalid resource url');
    if (
      estimatedMinutes !== null &&
      (!Number.isInteger(estimatedMinutes) || estimatedMinutes < 1 || estimatedMinutes > 1440)
    ) {
      reasons.push('invalid estimatedMinutes');
    }
    if (!createdAt || !updatedAt) reasons.push('invalid timestamps');

    const titleKey = `${topicLegacyId}::${title.toLowerCase()}`;
    if (title && topicLegacyId && seenResourceTitlesByTopic.has(titleKey)) {
      reasons.push(`duplicate resource "${title}" within topic "${topicLegacyId}"`);
    }

    if (reasons.length > 0) {
      rejected.push({ domain: 'resources', legacyMongoId: legacyMongoId || null, reasons });
      continue;
    }

    seenResourceTitlesByTopic.add(titleKey);
    validResources.push({
      legacyMongoId,
      topicLegacyId,
      title,
      description,
      type,
      url,
      estimatedMinutes,
      createdAt,
      updatedAt,
    });
  }

  // 5. Enrollments (resolve studentId via Phase 2 PostgreSQL identityRepository)
  const validEnrollments = [];
  const seenStudentSubjectPairs = new Set();
  const studentLegacyIds = [...new Set(rawEnrollments.map((e) => String(e?.studentId || '')).filter(isValidObjectId))];
  const pgUsers = await identityRepository.findManyByLegacyMongoIds(studentLegacyIds, {
    executor: pgExecutor,
  });
  const pgUserByLegacyId = new Map(pgUsers.map((u) => [u.legacyMongoId, u]));

  for (const doc of rawEnrollments) {
    const legacyMongoId = doc?._id == null ? '' : String(doc._id);
    const studentLegacyId = doc?.studentId == null ? '' : String(doc.studentId);
    const subjectLegacyId = doc?.subjectId == null ? '' : String(doc.subjectId);
    const status = doc?.status ?? ENROLLMENT_STATUSES.ENROLLED;
    const enrolledAt = toDate(doc?.enrolledAt || doc?.createdAt);
    const completedAt = doc?.completedAt ? toDate(doc.completedAt) : null;
    const createdAt = toDate(doc?.createdAt || enrolledAt);
    const updatedAt = toDate(doc?.updatedAt, createdAt || new Date());

    const reasons = [];
    if (!isValidObjectId(legacyMongoId)) reasons.push('invalid or missing _id');
    const studentUser = pgUserByLegacyId.get(studentLegacyId);
    if (!isValidObjectId(studentLegacyId) || !studentUser) {
      reasons.push(`unmapped studentId "${studentLegacyId}" (missing in PostgreSQL users)`);
    }
    if (!isValidObjectId(subjectLegacyId) || !subjectByLegacyId.has(subjectLegacyId)) {
      reasons.push(`orphaned subjectId "${subjectLegacyId}"`);
    }
    if (!VALID_ENROLLMENT_STATUSES.has(status)) {
      reasons.push(`invalid enrollment status "${String(status)}"`);
    }
    if (!enrolledAt || !createdAt || !updatedAt || (doc?.completedAt && !completedAt)) {
      reasons.push('invalid timestamps');
    }

    const pairKey = `${studentLegacyId}::${subjectLegacyId}`;
    if (studentLegacyId && subjectLegacyId && seenStudentSubjectPairs.has(pairKey)) {
      reasons.push(`duplicate enrollment for student "${studentLegacyId}" and subject "${subjectLegacyId}"`);
    }

    if (reasons.length > 0) {
      rejected.push({ domain: 'enrollments', legacyMongoId: legacyMongoId || null, reasons });
      continue;
    }

    seenStudentSubjectPairs.add(pairKey);
    validEnrollments.push({
      legacyMongoId,
      studentPgId: studentUser.id,
      studentLegacyId,
      subjectLegacyId,
      status,
      enrolledAt,
      completedAt,
      createdAt,
      updatedAt,
    });
  }

  return {
    sourceCounts: {
      subjects: rawSubjects.length,
      topics: rawTopics.length,
      questions: rawQuestions.length,
      resources: rawResources.length,
      enrollments: rawEnrollments.length,
    },
    validSubjects,
    validTopics,
    validQuestions,
    validResources,
    validEnrollments,
    rejected,
  };
}

/**
 * Verifies post-backfill referential & field integrity inside the migration
 * transaction before committing.
 */
async function verifyMigratedData(
  {
    validSubjects,
    validTopics,
    validQuestions,
    validResources,
    validEnrollments,
    pgSubjectByLegacyId,
    pgTopicByLegacyId,
  },
  { executor }
) {
  const mismatches = [];

  for (const src of validSubjects) {
    const row = await subjectRepository.findByLegacyMongoId(src.legacyMongoId, { executor });
    if (!row || !isValidUuid(row.id) || row.name !== src.name || row.difficulty !== src.difficulty) {
      mismatches.push({ domain: 'subjects', legacyMongoId: src.legacyMongoId, reason: 'field/id mismatch' });
    }
  }

  for (const src of validTopics) {
    const row = await topicRepository.findByLegacyMongoId(src.legacyMongoId, { executor });
    const expectedSubject = pgSubjectByLegacyId.get(src.subjectLegacyId);
    if (
      !row ||
      !isValidUuid(row.id) ||
      row.name !== src.name ||
      row.order !== src.order ||
      row.subjectId !== expectedSubject?.id
    ) {
      mismatches.push({ domain: 'topics', legacyMongoId: src.legacyMongoId, reason: 'field/FK mismatch' });
    }
  }

  for (const src of validQuestions) {
    const row = await questionRepository.findByLegacyMongoId(src.legacyMongoId, {
      includeAnswerFields: true,
      executor,
    });
    const expectedSubject = pgSubjectByLegacyId.get(src.subjectLegacyId);
    const expectedTopic = pgTopicByLegacyId.get(src.topicLegacyId);
    if (
      !row ||
      !isValidUuid(row.id) ||
      row.question !== src.question ||
      row.correctAnswer !== src.correctAnswer ||
      row.subjectId !== expectedSubject?.id ||
      row.topicId !== expectedTopic?.id
    ) {
      mismatches.push({ domain: 'questions', legacyMongoId: src.legacyMongoId, reason: 'field/FK mismatch' });
    }
  }

  for (const src of validResources) {
    const row = await resourceRepository.findByLegacyMongoId(src.legacyMongoId, { executor });
    const expectedTopic = pgTopicByLegacyId.get(src.topicLegacyId);
    if (!row || !isValidUuid(row.id) || row.title !== src.title || row.url !== src.url || row.topicId !== expectedTopic?.id) {
      mismatches.push({ domain: 'resources', legacyMongoId: src.legacyMongoId, reason: 'field/FK mismatch' });
    }
  }

  for (const src of validEnrollments) {
    const row = await enrollmentRepository.findByLegacyMongoId(src.legacyMongoId, { executor });
    const expectedSubject = pgSubjectByLegacyId.get(src.subjectLegacyId);
    if (
      !row ||
      !isValidUuid(row.id) ||
      row.studentId !== src.studentPgId ||
      row.subjectId !== expectedSubject?.id ||
      row.status !== src.status
    ) {
      mismatches.push({ domain: 'enrollments', legacyMongoId: src.legacyMongoId, reason: 'field/FK mismatch' });
    }
  }

  return {
    verified: mismatches.length === 0,
    verifiedCounts: {
      subjects: validSubjects.length,
      topics: validTopics.length,
      questions: validQuestions.length,
      resources: validResources.length,
      enrollments: validEnrollments.length,
    },
    mismatches,
  };
}

/**
 * Repeatable MongoDB -> PostgreSQL Curriculum & Enrollment migration script.
 * Runs in strict topological FK order inside a single PostgreSQL transaction
 * without deleting or modifying MongoDB source records.
 */
export async function migrateCurriculumAndEnrollments({
  mongoDb = mongoose.connection.db,
  pool,
  logger = console,
} = {}) {
  if (!mongoDb) {
    throw new Error('MongoDB database connection is required to backfill curriculum and enrollments');
  }
  if (!pool) {
    throw new Error('PostgreSQL pool is required to backfill curriculum and enrollments');
  }

  const destinationCountsBefore = {
    subjects: await subjectRepository.countAll({ executor: pool }),
    topics: await topicRepository.countAll({ executor: pool }),
    questions: await questionRepository.countAll({ executor: pool }),
    resources: await resourceRepository.countAll({ executor: pool }),
    enrollments: await enrollmentRepository.countAll({ executor: pool }),
  };

  const validated = await validateSourceCurriculumAndEnrollments({
    mongoDb,
    pgExecutor: pool,
  });

  if (validated.rejected.length > 0) {
    const err = new Error(
      `Curriculum/Enrollment migration aborted: ${validated.rejected.length} invalid or orphaned source record(s) detected`
    );
    err.report = {
      sourceCounts: validated.sourceCounts,
      destinationCountsBefore,
      rejected: validated.rejected,
    };
    throw err;
  }

  const inserted = { subjects: 0, topics: 0, topicPrerequisites: 0, questions: 0, resources: 0, enrollments: 0 };
  const skipped = { subjects: 0, topics: 0, questions: 0, resources: 0, enrollments: 0 };

  let verification;

  await withPgTransaction(
    async (client) => {
      const pgSubjectByLegacyId = new Map();
      const pgTopicByLegacyId = new Map();

      // 1. Subjects
      for (const s of validated.validSubjects) {
        const res = await subjectRepository.insertBackfilled(s, { executor: client });
        if (res.status === 'inserted') inserted.subjects += 1;
        else skipped.subjects += 1;
        pgSubjectByLegacyId.set(s.legacyMongoId, res.record);
      }

      // 2. Topics
      for (const t of validated.validTopics) {
        const pgSubject = pgSubjectByLegacyId.get(t.subjectLegacyId);
        const res = await topicRepository.insertBackfilled(
          { ...t, subjectId: pgSubject.id },
          { executor: client }
        );
        if (res.status === 'inserted') inserted.topics += 1;
        else skipped.topics += 1;
        pgTopicByLegacyId.set(t.legacyMongoId, res.record);
      }

      // 3. Normalized topic_prerequisites edges (second pass after all sibling topics exist)
      for (const t of validated.validTopics) {
        const pgTopic = pgTopicByLegacyId.get(t.legacyMongoId);
        const edges = await topicRepository.syncTopicPrerequisites(
          pgTopic.id,
          pgTopic.subjectId,
          t.prerequisites,
          { executor: client }
        );
        inserted.topicPrerequisites += edges.length;
      }

      // 4. Questions
      for (const q of validated.validQuestions) {
        const pgSubject = pgSubjectByLegacyId.get(q.subjectLegacyId);
        const pgTopic = pgTopicByLegacyId.get(q.topicLegacyId);
        const res = await questionRepository.insertBackfilled(
          { ...q, subjectId: pgSubject.id, topicId: pgTopic.id },
          { executor: client }
        );
        if (res.status === 'inserted') inserted.questions += 1;
        else skipped.questions += 1;
      }

      // 5. Resources
      for (const r of validated.validResources) {
        const pgTopic = pgTopicByLegacyId.get(r.topicLegacyId);
        const res = await resourceRepository.insertBackfilled(
          { ...r, topicId: pgTopic.id },
          { executor: client }
        );
        if (res.status === 'inserted') inserted.resources += 1;
        else skipped.resources += 1;
      }

      // 6. Enrollments (mapped to PostgreSQL users.id + subjects.id UUIDs)
      for (const e of validated.validEnrollments) {
        const pgSubject = pgSubjectByLegacyId.get(e.subjectLegacyId);
        const res = await enrollmentRepository.insertBackfilled(
          {
            legacyMongoId: e.legacyMongoId,
            studentId: e.studentPgId,
            subjectId: pgSubject.id,
            status: e.status,
            enrolledAt: e.enrolledAt,
            completedAt: e.completedAt,
            createdAt: e.createdAt,
            updatedAt: e.updatedAt,
          },
          { executor: client }
        );
        if (res.status === 'inserted') inserted.enrollments += 1;
        else skipped.enrollments += 1;
      }

      verification = await verifyMigratedData(
        {
          ...validated,
          pgSubjectByLegacyId,
          pgTopicByLegacyId,
        },
        { executor: client }
      );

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
    subjects: await subjectRepository.countAll({ executor: pool }),
    topics: await topicRepository.countAll({ executor: pool }),
    questions: await questionRepository.countAll({ executor: pool }),
    resources: await resourceRepository.countAll({ executor: pool }),
    enrollments: await enrollmentRepository.countAll({ executor: pool }),
  };

  const summary = {
    sourceCounts: validated.sourceCounts,
    destinationCountsBefore,
    destinationCountsAfter,
    inserted,
    skipped,
    rejectedCount: 0,
    verified: verification.verified,
    verifiedCounts: verification.verifiedCounts,
  };

  logger?.info?.('[migrateCurriculumAndEnrollments] Summary:', summary);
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
    await migrateCurriculumAndEnrollments({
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
    console.error('[migrateCurriculumAndEnrollments] Failed:', err.message);
    if (err.report) {
      console.error('[migrateCurriculumAndEnrollments] Details:', JSON.stringify(err.report));
    }
    process.exit(1);
  });
}
