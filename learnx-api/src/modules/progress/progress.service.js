import { PASSING_TOPIC_SCORE } from '../../config/learningRules.js';
import { assertStudentEnrolled } from '../../middleware/enrollmentMiddleware.js';
import { badRequest, forbidden, notFound } from '../../utils/ApiError.js';
import { allocateTransitionalMongoId, getExternalEntityId } from '../../utils/pgRepositoryUtils.js';
import { withPgTransaction } from '../../utils/postgresTransaction.js';
import { ENROLLMENT_STATUSES } from '../enrollments/enrollment.constants.js';
import { toEnrollmentBaseResponse } from '../enrollments/enrollment.mapper.js';
import { enrollmentRepository } from '../enrollments/enrollment.repository.js';
import { computeSubjectProgressPercent } from '../enrollments/enrollment.service.js';
import { identityRepository } from '../identity/identity.repository.js';
import { questionRepository } from '../questions/question.repository.js';
import { resourceRepository } from '../resources/resource.repository.js';
import { toSubjectResponse } from '../subjects/subject.mapper.js';
import { subjectRepository } from '../subjects/subject.repository.js';
import { topicRepository } from '../topics/topic.repository.js';
import { toLessonProgressResponse } from './progress.mapper.js';
import { progressRepository } from './progress.repository.js';

function syncLockedEnrollmentState(enrollment, lockedEnrollment) {
  if (!lockedEnrollment) return enrollment;
  enrollment.status = lockedEnrollment.status;
  enrollment.completedAt = lockedEnrollment.completedAt ?? null;
  enrollment.updatedAt = lockedEnrollment.updatedAt;
  return enrollment;
}

/**
 * Recalculates and persists PostgreSQL Enrollment status & completion timestamp
 * strictly from PostgreSQL Topic and LessonProgress records inside the active
 * transaction executor, reading the post-lock enrollment row so concurrent
 * completions never overwrite an existing `completedAt`.
 */
export async function recalculateEnrollmentStatus({
  studentId,
  subjectId,
  enrollment,
  executor = null,
}) {
  const pgSubjectId = enrollment.pgSubjectId || enrollment.subjectId;
  const pgStudentId = enrollment.pgStudentId;
  const pgEnrollmentId = enrollment.pgId;

  const subjectTopics = await topicRepository.list({ subjectId: pgSubjectId }, { executor });
  const progressRows = await progressRepository.findByStudentAndSubject(
    pgStudentId,
    pgSubjectId,
    { executor }
  );
  const currentEnrollmentRow = pgEnrollmentId
    ? await enrollmentRepository.findById(pgEnrollmentId, { executor })
    : null;
  const authoritativeCompletedAt = currentEnrollmentRow
    ? currentEnrollmentRow.completedAt ?? null
    : enrollment.completedAt ?? null;

  const totalTopicsCount = subjectTopics.length;
  const activeTopicPgIds = new Set(subjectTopics.map((topic) => topic.id));
  const activeProgress = progressRows.filter((row) => activeTopicPgIds.has(row.topicId));

  const completedTopicsCount = activeProgress.filter((doc) => doc.completed).length;
  const hasAnyActivity = activeProgress.some(
    (doc) =>
      doc.completed ||
      (Array.isArray(doc.completedResourcePgIds) && doc.completedResourcePgIds.length > 0) ||
      doc.lastQuizAt != null
  );

  let nextStatus = ENROLLMENT_STATUSES.ENROLLED;
  let nextCompletedAt = null;
  if (totalTopicsCount > 0 && completedTopicsCount === totalTopicsCount) {
    nextStatus = ENROLLMENT_STATUSES.COMPLETED;
    nextCompletedAt = authoritativeCompletedAt || new Date();
  } else if (hasAnyActivity) {
    nextStatus = ENROLLMENT_STATUSES.IN_PROGRESS;
  }

  const updatedEnrollment = await enrollmentRepository.updateStatusById(
    pgEnrollmentId,
    { status: nextStatus, completedAt: nextCompletedAt },
    { executor }
  );

  enrollment.status = updatedEnrollment.status;
  enrollment.completedAt = updatedEnrollment.completedAt;
  enrollment.updatedAt = updatedEnrollment.updatedAt;

  return {
    subjectId: String(subjectId),
    enrollmentId: enrollment.id,
    status: updatedEnrollment.status,
    completedAt: updatedEnrollment.completedAt,
    completedTopicsCount,
    totalTopicsCount,
    progressPercent: computeSubjectProgressPercent(completedTopicsCount, totalTopicsCount),
  };
}

async function evaluateTopicEligibility({ pgTopicId, progressDoc, executor = null }) {
  const [topicResources, topicQuestionCount] = await Promise.all([
    resourceRepository.list({ topicId: pgTopicId }, { executor }),
    questionRepository.countByTopicId(pgTopicId, { executor }),
  ]);

  const validResourceExternalIds = new Set(topicResources.map((r) => getExternalEntityId(r)));
  const completedResourceIds = (progressDoc?.completedResourceIds || [])
    .map(String)
    .filter((id) => validResourceExternalIds.has(id));

  const totalResourcesCount = validResourceExternalIds.size;
  const completedResourcesCount = completedResourceIds.length;
  const allResourcesCompleted = completedResourcesCount >= totalResourcesCount;

  const bestQuizScore = progressDoc?.bestQuizScore ?? null;
  const quizPassed =
    Boolean(progressDoc?.quizPassed) ||
    (bestQuizScore !== null && bestQuizScore >= PASSING_TOPIC_SCORE);

  const canComplete = allResourcesCompleted && (topicQuestionCount === 0 || quizPassed);

  return {
    totalResourcesCount,
    completedResourcesCount,
    completedResourceIds,
    allResourcesCompleted,
    questionCount: topicQuestionCount,
    bestQuizScore,
    lastQuizScore: progressDoc?.lastQuizScore ?? null,
    quizPassed,
    canComplete,
  };
}

function toCleanEnrollmentPayload(enrollment) {
  const { pgId: _pgId, pgStudentId: _ps, pgSubjectId: _psub, _id: _mongoId, ...rest } = enrollment;
  return rest;
}

/**
 * Idempotently marks a Resource complete in PostgreSQL inside a transaction,
 * acquires parent->child row locks (`enrollments` -> `lesson_progress`), and
 * recalculates Enrollment progress atomically.
 */
export async function completeResource(studentExternalId, resourceExternalId) {
  const resource = await resourceRepository.findByLegacyMongoId(resourceExternalId);
  if (!resource) {
    throw notFound(`Resource ${resourceExternalId} not found`);
  }

  const topic = await topicRepository.findById(resource.topicId);
  if (!topic) {
    throw notFound(`Topic ${resource.topicLegacyMongoId || resource.topicId} not found`);
  }

  const subject = await subjectRepository.findById(topic.subjectId);
  if (!subject) {
    throw notFound(`Subject ${topic.subjectLegacyMongoId || topic.subjectId} not found`);
  }

  const subjectExternalId = getExternalEntityId(subject);
  const enrollment = await assertStudentEnrolled(studentExternalId, subjectExternalId);

  return withPgTransaction(async (client) => {
    // Canonical lock order: parent enrollment row -> child topic lesson_progress row
    const lockedEnrollment = await enrollmentRepository.lockByIdForUpdate(enrollment.pgId, {
      executor: client,
    });
    syncLockedEnrollmentState(enrollment, lockedEnrollment);

    const now = new Date();
    const lockedProgress = await progressRepository.upsertAndLockForTopic(
      {
        studentId: enrollment.pgStudentId,
        enrollmentId: enrollment.pgId,
        subjectId: enrollment.pgSubjectId,
        topicId: topic.id,
        lastAccessedAt: now,
        legacyMongoId: allocateTransitionalMongoId(),
      },
      { executor: client }
    );

    await progressRepository.addResourceCompletion(
      {
        progressId: lockedProgress.id,
        topicId: topic.id,
        resourceId: resource.id,
        completedAt: now,
      },
      { executor: client }
    );

    const updatedProgress = await progressRepository.updateTopicState(
      lockedProgress.id,
      { lastAccessedAt: now },
      { executor: client }
    );

    const subjectProgress = await recalculateEnrollmentStatus({
      studentId: studentExternalId,
      subjectId: subjectExternalId,
      enrollment,
      executor: client,
    });

    const eligibility = await evaluateTopicEligibility({
      pgTopicId: topic.id,
      progressDoc: updatedProgress,
      executor: client,
    });

    return {
      topicProgress: {
        ...toLessonProgressResponse(updatedProgress),
        ...eligibility,
      },
      subjectProgress,
      enrollment: toCleanEnrollmentPayload(enrollment),
    };
  });
}

/**
 * Marks a Topic complete inside a PostgreSQL transaction only after verifying
 * server-side that all Topic Resources are completed and (if questions exist)
 * the student has achieved a passing quiz score >= 60%.
 */
export async function completeTopic(studentExternalId, topicExternalId) {
  const topic = await topicRepository.findByLegacyMongoId(topicExternalId);
  if (!topic) {
    throw notFound(`Topic ${topicExternalId} not found`);
  }

  const subject = await subjectRepository.findById(topic.subjectId);
  if (!subject) {
    throw notFound(`Subject ${topic.subjectLegacyMongoId || topic.subjectId} not found`);
  }

  const subjectExternalId = getExternalEntityId(subject);
  const enrollment = await assertStudentEnrolled(studentExternalId, subjectExternalId);

  return withPgTransaction(async (client) => {
    // Canonical lock order: parent enrollment row -> child topic lesson_progress row
    const lockedEnrollment = await enrollmentRepository.lockByIdForUpdate(enrollment.pgId, {
      executor: client,
    });
    syncLockedEnrollmentState(enrollment, lockedEnrollment);

    const now = new Date();
    const lockedProgress = await progressRepository.upsertAndLockForTopic(
      {
        studentId: enrollment.pgStudentId,
        enrollmentId: enrollment.pgId,
        subjectId: enrollment.pgSubjectId,
        topicId: topic.id,
        lastAccessedAt: now,
        legacyMongoId: allocateTransitionalMongoId(),
      },
      { executor: client }
    );

    const eligibility = await evaluateTopicEligibility({
      pgTopicId: topic.id,
      progressDoc: lockedProgress,
      executor: client,
    });

    if (!eligibility.allResourcesCompleted) {
      throw badRequest('All topic resources must be completed before completing this topic');
    }

    if (eligibility.questionCount > 0 && !eligibility.quizPassed) {
      throw badRequest(
        `A passing quiz score of at least ${PASSING_TOPIC_SCORE}% is required to complete this topic`
      );
    }

    const updatedProgress = await progressRepository.updateTopicState(
      lockedProgress.id,
      {
        completed: true,
        completedAt: lockedProgress.completedAt || now,
        lastAccessedAt: now,
      },
      { executor: client }
    );

    const subjectProgress = await recalculateEnrollmentStatus({
      studentId: studentExternalId,
      subjectId: subjectExternalId,
      enrollment,
      executor: client,
    });

    return {
      topicProgress: {
        ...toLessonProgressResponse(updatedProgress),
        ...eligibility,
        completed: true,
        completedAt: updatedProgress.completedAt,
      },
      subjectProgress,
      enrollment: toCleanEnrollmentPayload(enrollment),
    };
  });
}

/**
 * Integration boundary invoked inside quizAttempt's PostgreSQL transaction
 * (after parent enrollment is locked and with topics sorted deterministically).
 */
export async function recordTopicQuizOutcome({
  studentId,
  subjectId,
  topicId,
  score,
  enrollment: providedEnrollment = null,
  pgTopic = null,
  executor = null,
  skipEnrollmentLock = false,
  skipEnrollmentRecalc = false,
}) {
  const topicExternalId = String(topicId);
  const subjectExternalId = String(subjectId);
  const enrollment =
    providedEnrollment || (await assertStudentEnrolled(studentId, subjectExternalId));
  const topic = pgTopic || (await topicRepository.findByLegacyMongoId(topicExternalId, { executor }));

  if (!topic) {
    throw notFound(`Topic ${topicExternalId} not found`);
  }

  const runWork = async (client) => {
    if (!skipEnrollmentLock) {
      const lockedEnrollment = await enrollmentRepository.lockByIdForUpdate(enrollment.pgId, {
        executor: client,
      });
      syncLockedEnrollmentState(enrollment, lockedEnrollment);
    }

    const now = new Date();
    const lockedProgress = await progressRepository.upsertAndLockForTopic(
      {
        studentId: enrollment.pgStudentId,
        enrollmentId: enrollment.pgId,
        subjectId: enrollment.pgSubjectId,
        topicId: topic.id,
        lastAccessedAt: now,
        legacyMongoId: allocateTransitionalMongoId(),
      },
      { executor: client }
    );

    const nextLastQuizScore = score;
    const nextBestQuizScore =
      lockedProgress.bestQuizScore == null
        ? score
        : Math.max(lockedProgress.bestQuizScore, score);
    const nextQuizPassed = Boolean(lockedProgress.quizPassed) || score >= PASSING_TOPIC_SCORE;

    const eligibility = await evaluateTopicEligibility({
      pgTopicId: topic.id,
      progressDoc: {
        ...lockedProgress,
        lastQuizScore: nextLastQuizScore,
        bestQuizScore: nextBestQuizScore,
        quizPassed: nextQuizPassed,
      },
      executor: client,
    });

    await progressRepository.updateTopicState(
      lockedProgress.id,
      {
        lastQuizScore: nextLastQuizScore,
        bestQuizScore: nextBestQuizScore,
        quizPassed: nextQuizPassed,
        lastQuizAt: now,
        lastAccessedAt: now,
        ...(eligibility.canComplete
          ? { completed: true, completedAt: lockedProgress.completedAt || now }
          : {}),
      },
      { executor: client }
    );

    if (skipEnrollmentRecalc) {
      return null;
    }

    return recalculateEnrollmentStatus({
      studentId,
      subjectId: subjectExternalId,
      enrollment,
      executor: client,
    });
  };

  if (executor) {
    return runWork(executor);
  }
  return withPgTransaction(runWork);
}

async function buildSubjectProgressReport(studentExternalId, pgEnrollment, pgSubject, { preloaded } = {}) {
  const baseEnrollment = toEnrollmentBaseResponse(pgEnrollment);
  const topics =
    preloaded?.topicsBySubjectPgId?.get(pgEnrollment.subjectId) ??
    (await topicRepository.list({ subjectId: pgEnrollment.subjectId }));
  const topicPgIds = topics.map((t) => t.id);

  let resources;
  let questionCountByTopic;
  let progressDocs;

  if (preloaded) {
    resources = [];
    for (const tid of topicPgIds) {
      const list = preloaded.resourcesByTopicPgId.get(tid);
      if (list) resources.push(...list);
    }
    questionCountByTopic = preloaded.questionCountByTopic;
    progressDocs = preloaded.progressBySubjectPgId.get(pgEnrollment.subjectId) || [];
  } else {
    [resources, questionCountByTopic, progressDocs] = await Promise.all([
      topicPgIds.length > 0 ? resourceRepository.list({ topicIds: topicPgIds }) : [],
      topicPgIds.length > 0 ? questionRepository.countGroupedByTopicIds(topicPgIds) : new Map(),
      progressRepository.findByStudentAndSubject(pgEnrollment.studentId, pgEnrollment.subjectId),
    ]);
  }

  const resourcesByTopic = new Map();
  for (const res of resources) {
    const tid = res.topicLegacyMongoId || res.topicId;
    if (!resourcesByTopic.has(tid)) resourcesByTopic.set(tid, new Set());
    resourcesByTopic.get(tid).add(getExternalEntityId(res));
  }

  const progressByTopic = new Map(
    progressDocs.map((doc) => [doc.topicLegacyMongoId || doc.topicId, doc])
  );

  const topicDetails = topics.map((topic) => {
    const tid = getExternalEntityId(topic);
    const validResourceIds = resourcesByTopic.get(tid) || new Set();
    const prog = progressByTopic.get(tid);
    const completedResourceIds = (prog?.completedResourceIds || [])
      .map(String)
      .filter((id) => validResourceIds.has(id));
    const totalResourcesCount = validResourceIds.size;
    const completedResourcesCount = completedResourceIds.length;
    const allResourcesCompleted = completedResourcesCount >= totalResourcesCount;
    const questionCount = questionCountByTopic.get(tid) || 0;
    const bestQuizScore = prog?.bestQuizScore ?? null;
    const quizPassed =
      Boolean(prog?.quizPassed) || (bestQuizScore !== null && bestQuizScore >= PASSING_TOPIC_SCORE);

    return {
      topicId: tid,
      name: topic.name,
      order: topic.order,
      completed: Boolean(prog?.completed),
      completedAt: prog?.completedAt || null,
      lastAccessedAt: prog?.lastAccessedAt || null,
      completedResourceIds,
      completedResourcesCount,
      totalResourcesCount,
      allResourcesCompleted,
      questionCount,
      bestQuizScore,
      lastQuizScore: prog?.lastQuizScore ?? null,
      quizPassed,
      canComplete: allResourcesCompleted && (questionCount === 0 || quizPassed),
    };
  });

  const completedTopicIds = topicDetails.filter((t) => t.completed).map((t) => t.topicId);
  const completedTopicsCount = completedTopicIds.length;
  const totalTopicsCount = topics.length;

  return {
    enrollmentId: baseEnrollment.id,
    subjectId: baseEnrollment.subjectId,
    subject: pgSubject ? toSubjectResponse(pgSubject) : null,
    status: baseEnrollment.status,
    enrolledAt: baseEnrollment.enrolledAt,
    completedAt: baseEnrollment.completedAt,
    completedTopicsCount,
    totalTopicsCount,
    progressPercent: computeSubjectProgressPercent(completedTopicsCount, totalTopicsCount),
    completedTopicIds,
    topics: topicDetails,
  };
}

export async function getSubjectProgress(studentExternalId, subjectExternalId) {
  const subject = await subjectRepository.findByLegacyMongoId(subjectExternalId);
  if (!subject) {
    throw notFound(`Subject ${subjectExternalId} not found`);
  }

  const enrollmentWrapper = await assertStudentEnrolled(studentExternalId, subjectExternalId);
  const pgEnrollment = await enrollmentRepository.findById(enrollmentWrapper.pgId);
  return buildSubjectProgressReport(studentExternalId, pgEnrollment, subject);
}

export async function getEnrollmentProgress(studentExternalId, enrollmentExternalId) {
  const pgEnrollment = await enrollmentRepository.findByLegacyMongoId(enrollmentExternalId);
  if (!pgEnrollment) {
    throw notFound(`Enrollment ${enrollmentExternalId} not found`);
  }
  const ownerExternalId = pgEnrollment.studentLegacyMongoId || pgEnrollment.studentId;
  if (String(ownerExternalId) !== String(studentExternalId)) {
    throw forbidden('You do not have permission to view this enrollment progress');
  }

  const subject = await subjectRepository.findById(pgEnrollment.subjectId);
  return buildSubjectProgressReport(studentExternalId, pgEnrollment, subject);
}

/**
 * Batch-loads all progress reports for a student in constant query count
 * (no N+1 per-enrollment queries).
 */
export async function getAllStudentProgress(studentExternalId) {
  const student = await identityRepository.findByLegacyMongoId(studentExternalId);
  if (!student) {
    return {
      enrollments: [],
      completedTopicIds: [],
      topics: [],
    };
  }

  const enrollments = await enrollmentRepository.findByStudentId(student.id);
  if (enrollments.length === 0) {
    return {
      enrollments: [],
      completedTopicIds: [],
      topics: [],
    };
  }

  const subjectPgIds = [...new Set(enrollments.map((e) => e.subjectId))];
  const [subjects, allTopics, allProgress] = await Promise.all([
    subjectRepository.findManyByIds(subjectPgIds),
    topicRepository.list({ subjectIds: subjectPgIds }),
    progressRepository.findByStudentId(student.id),
  ]);

  const allTopicPgIds = allTopics.map((t) => t.id);
  const [allResources, questionCountByTopic] = await Promise.all([
    allTopicPgIds.length > 0 ? resourceRepository.list({ topicIds: allTopicPgIds }) : [],
    allTopicPgIds.length > 0
      ? questionRepository.countGroupedByTopicIds(allTopicPgIds)
      : new Map(),
  ]);

  const subjectByPgId = new Map(subjects.map((s) => [s.id, s]));
  const topicsBySubjectPgId = new Map();
  for (const t of allTopics) {
    if (!topicsBySubjectPgId.has(t.subjectId)) topicsBySubjectPgId.set(t.subjectId, []);
    topicsBySubjectPgId.get(t.subjectId).push(t);
  }
  const resourcesByTopicPgId = new Map();
  for (const r of allResources) {
    if (!resourcesByTopicPgId.has(r.topicId)) resourcesByTopicPgId.set(r.topicId, []);
    resourcesByTopicPgId.get(r.topicId).push(r);
  }
  const progressBySubjectPgId = new Map();
  for (const p of allProgress) {
    if (!progressBySubjectPgId.has(p.subjectId)) progressBySubjectPgId.set(p.subjectId, []);
    progressBySubjectPgId.get(p.subjectId).push(p);
  }

  const preloaded = {
    topicsBySubjectPgId,
    resourcesByTopicPgId,
    questionCountByTopic,
    progressBySubjectPgId,
  };

  const enrollmentReports = await Promise.all(
    enrollments.map((enrollment) =>
      buildSubjectProgressReport(
        studentExternalId,
        enrollment,
        subjectByPgId.get(enrollment.subjectId) || null,
        { preloaded }
      )
    )
  );

  const completedTopicIds = enrollmentReports.flatMap((report) => report.completedTopicIds);
  const topics = enrollmentReports.flatMap((report) =>
    report.topics.map((topic) => ({
      ...topic,
      subjectId: report.subjectId,
      enrollmentId: report.enrollmentId,
    }))
  );

  return {
    enrollments: enrollmentReports,
    completedTopicIds,
    topics,
  };
}
