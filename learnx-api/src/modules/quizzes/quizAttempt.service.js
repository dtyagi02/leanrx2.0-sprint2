import { assertStudentEnrolled } from '../../middleware/enrollmentMiddleware.js';
import { badRequest, forbidden, notFound } from '../../utils/ApiError.js';
import { allocateTransitionalMongoId, getExternalEntityId } from '../../utils/pgRepositoryUtils.js';
import { withPgTransaction } from '../../utils/postgresTransaction.js';
import { enrollmentRepository } from '../enrollments/enrollment.repository.js';
import { identityRepository } from '../identity/identity.repository.js';
import { recalculateEnrollmentStatus, recordTopicQuizOutcome } from '../progress/progress.service.js';
import { questionRepository } from '../questions/question.repository.js';
import { subjectRepository } from '../subjects/subject.repository.js';
import { topicRepository } from '../topics/topic.repository.js';
import { QUIZ_TYPES } from './quizAttempt.constants.js';
import { toQuizAttemptResponse } from './quizAttempt.mapper.js';
import { quizAttemptRepository } from './quizAttempt.repository.js';

/**
 * Server-side grading helper matching LearnX formulas:
 * - overall score = Math.round(correctCount * 100 / total)
 * - per-topic score = Math.round(topicCorrect * 100 / topicTotal)
 * Captures the complete immutable question snapshot (`questionText`, `options`,
 * `selectedAnswer`, `correctAnswer`, `correct`, `explanation`, and original IDs).
 */
export function gradeQuizSubmission(submittedResults, questionByExternalId) {
  const gradedQuestionResults = [];
  const resultsByTopicPgId = new Map();

  for (const submitted of submittedResults) {
    const question = questionByExternalId.get(String(submitted.questionId));
    if (!question) {
      throw notFound(`Question ${submitted.questionId} not found`);
    }

    const selected = submitted.selectedAnswer ?? -1;
    if (selected < -1 || selected >= (question.options?.length ?? 4)) {
      throw badRequest(
        `Invalid selectedAnswer ${selected} for question ${getExternalEntityId(question)}`
      );
    }

    const isCorrect = selected === question.correctAnswer;
    const questionExternalId = getExternalEntityId(question);
    const topicExternalId = question.topicLegacyMongoId || question.topicId;

    const graded = {
      questionId: question.id,
      originalQuestionId: questionExternalId,
      subjectId: question.subjectId,
      topicId: question.topicId,
      originalTopicId: topicExternalId,
      questionText: question.question,
      options: [...question.options],
      selectedAnswer: selected,
      correctAnswer: question.correctAnswer,
      correct: isCorrect,
      explanation: question.explanation || '',
    };
    gradedQuestionResults.push(graded);

    if (!resultsByTopicPgId.has(question.topicId)) {
      resultsByTopicPgId.set(question.topicId, {
        topicId: question.topicId,
        originalTopicId: topicExternalId,
        items: [],
      });
    }
    resultsByTopicPgId.get(question.topicId).items.push(graded);
  }

  const total = gradedQuestionResults.length;
  const correctCount = gradedQuestionResults.reduce((sum, item) => sum + (item.correct ? 1 : 0), 0);
  const incorrectCount = total - correctCount;
  const score = Math.round((correctCount * 100) / total);

  const topicScores = [...resultsByTopicPgId.values()].map(
    ({ topicId, originalTopicId, items }) => {
      const topicCorrect = items.reduce((sum, item) => sum + (item.correct ? 1 : 0), 0);
      const topicTotal = items.length;
      return {
        topicId,
        originalTopicId,
        correct: topicCorrect,
        total: topicTotal,
        score: Math.round((topicCorrect * 100) / topicTotal),
      };
    }
  );

  return {
    total,
    correctCount,
    incorrectCount,
    score,
    topicScores,
    questionResults: gradedQuestionResults,
  };
}

/**
 * Atomically validates, grades, persists an immutable QuizAttempt snapshot,
 * and updates LessonProgress + Enrollment status inside one PostgreSQL
 * transaction using canonical parent->child row locking (`enrollments` ->
 * sorted `lesson_progress` rows) to prevent concurrency anomalies/deadlocks.
 */
export async function submitQuizAttempt(studentExternalId, payload) {
  const { subjectId: subjectExternalId, topicId: topicExternalId, quizType, questionResults: submitted } = payload;

  const uniqueQuestionIds = new Set(submitted.map((item) => String(item.questionId)));
  if (uniqueQuestionIds.size !== submitted.length) {
    throw badRequest('A quiz attempt cannot contain the same question twice');
  }

  const subject = await subjectRepository.findByLegacyMongoId(subjectExternalId);
  if (!subject) {
    throw notFound(`Subject ${subjectExternalId} not found`);
  }

  let topic = null;
  if (quizType === QUIZ_TYPES.TOPIC) {
    topic = await topicRepository.findByLegacyMongoId(topicExternalId);
    if (!topic) {
      throw notFound(`Topic ${topicExternalId} not found`);
    }
    if (topic.subjectId !== subject.id) {
      throw badRequest('Topic does not belong to the specified subject');
    }
  }

  const questionDocs = await questionRepository.findManyByLegacyMongoIds(
    [...uniqueQuestionIds],
    { includeAnswerFields: true }
  );
  const questionByExternalId = new Map(questionDocs.map((q) => [getExternalEntityId(q), q]));

  for (const item of submitted) {
    const question = questionByExternalId.get(String(item.questionId));
    if (!question) {
      throw notFound(`Question ${item.questionId} not found`);
    }
    const qSubjectExternalId = question.subjectLegacyMongoId || question.subjectId;
    const qTopicExternalId = question.topicLegacyMongoId || question.topicId;

    if (
      (item.subjectId != null && String(item.subjectId) !== String(qSubjectExternalId)) ||
      (item.topicId != null && String(item.topicId) !== String(qTopicExternalId))
    ) {
      throw badRequest('Question subject and topic do not match the submitted result');
    }
    if (String(qSubjectExternalId) !== String(subjectExternalId)) {
      throw badRequest('Submitted question does not belong to the specified subject');
    }
    if (quizType === QUIZ_TYPES.TOPIC && String(qTopicExternalId) !== String(topicExternalId)) {
      throw badRequest('Submitted question does not belong to the specified topic');
    }
  }

  const enrollment = await assertStudentEnrolled(studentExternalId, subjectExternalId);

  return withPgTransaction(async (client) => {
    // 1. Canonical lock order: parent enrollment FIRST
    const lockedEnrollment = await enrollmentRepository.lockByIdForUpdate(enrollment.pgId, {
      executor: client,
    });
    if (lockedEnrollment) {
      enrollment.status = lockedEnrollment.status;
      enrollment.completedAt = lockedEnrollment.completedAt ?? null;
      enrollment.updatedAt = lockedEnrollment.updatedAt;
    }

    // 2. Grade strictly on the server
    const graded = gradeQuizSubmission(submitted, questionByExternalId);

    // 3. Persist immutable QuizAttempt snapshot + child breakdown rows
    const attempt = await quizAttemptRepository.createAttempt(
      {
        legacyMongoId: allocateTransitionalMongoId(),
        studentId: enrollment.pgStudentId,
        subjectId: subject.id,
        topicId: quizType === QUIZ_TYPES.TOPIC ? topic.id : null,
        originalTopicId: quizType === QUIZ_TYPES.TOPIC ? topicExternalId : null,
        quizType,
        score: graded.score,
        total: graded.total,
        correctCount: graded.correctCount,
        incorrectCount: graded.incorrectCount,
        attemptedAt: new Date(),
        topicScores: graded.topicScores,
        questionResults: graded.questionResults,
      },
      { executor: client }
    );

    // 4. Update LessonProgress rows in deterministic ascending topic UUID order (deadlock-free)
    const sortedTopicScores = graded.topicScores
      .slice()
      .sort((a, b) => a.topicId.localeCompare(b.topicId));

    const topicByPgId = new Map();
    if (quizType === QUIZ_TYPES.TOPIC && topic) {
      topicByPgId.set(topic.id, topic);
    } else {
      const topics = await topicRepository.list({ subjectId: subject.id }, { executor: client });
      for (const t of topics) topicByPgId.set(t.id, t);
    }

    for (const topicScore of sortedTopicScores) {
      await recordTopicQuizOutcome({
        studentId: studentExternalId,
        subjectId: subjectExternalId,
        topicId: topicScore.originalTopicId,
        score: topicScore.score,
        enrollment,
        pgTopic: topicByPgId.get(topicScore.topicId) || null,
        executor: client,
        skipEnrollmentLock: true,
        skipEnrollmentRecalc: true,
      });
    }

    // 5. Recompute parent enrollment status once at transaction tail
    await recalculateEnrollmentStatus({
      studentId: studentExternalId,
      subjectId: subjectExternalId,
      enrollment,
      executor: client,
    });

    return toQuizAttemptResponse(attempt);
  });
}

/**
 * Shared paginated/unpaginated quiz attempt listing helper used by both
 * student history and admin oversight.
 */
export async function queryQuizAttempts({ studentId, subjectId, topicId, page, limit } = {}) {
  let pgStudentId;
  let pgSubjectId;
  let pgTopicId;

  if (studentId) {
    const student = await identityRepository.findByLegacyMongoId(studentId);
    if (!student) {
      return page !== undefined || limit !== undefined
        ? {
            paginated: true,
            items: [],
            pagination: {
              page: page ?? 1,
              limit: limit ?? 10,
              totalItems: 0,
              totalPages: 0,
              hasNextPage: false,
              hasPrevPage: false,
            },
          }
        : { paginated: false, items: [] };
    }
    pgStudentId = student.id;
  }

  if (subjectId) {
    const subject = await subjectRepository.findByLegacyMongoId(subjectId);
    if (!subject) {
      return page !== undefined || limit !== undefined
        ? {
            paginated: true,
            items: [],
            pagination: {
              page: page ?? 1,
              limit: limit ?? 10,
              totalItems: 0,
              totalPages: 0,
              hasNextPage: false,
              hasPrevPage: false,
            },
          }
        : { paginated: false, items: [] };
    }
    pgSubjectId = subject.id;
  }

  if (topicId) {
    const topic = await topicRepository.findByLegacyMongoId(topicId);
    if (!topic) {
      return page !== undefined || limit !== undefined
        ? {
            paginated: true,
            items: [],
            pagination: {
              page: page ?? 1,
              limit: limit ?? 10,
              totalItems: 0,
              totalPages: 0,
              hasNextPage: false,
              hasPrevPage: false,
            },
          }
        : { paginated: false, items: [] };
    }
    pgTopicId = topic.id;
  }

  const result = await quizAttemptRepository.queryAttempts({
    studentId: pgStudentId,
    subjectId: pgSubjectId,
    topicId: pgTopicId,
    page,
    limit,
  });

  const mappedItems = result.items.map(toQuizAttemptResponse);
  if (!result.paginated) {
    return { paginated: false, items: mappedItems };
  }

  const totalPages = Math.ceil(result.totalItems / result.limit);
  return {
    paginated: true,
    items: mappedItems,
    pagination: {
      page: result.page,
      limit: result.limit,
      totalItems: result.totalItems,
      totalPages,
      hasNextPage: result.page < totalPages,
      hasPrevPage: result.page > 1,
    },
  };
}

export async function getStudentQuizAttemptById(studentExternalId, attemptExternalId) {
  const attempt = await quizAttemptRepository.findByLegacyMongoId(attemptExternalId);
  if (!attempt) {
    throw notFound(`Quiz attempt ${attemptExternalId} not found`);
  }
  const ownerExternalId = attempt.studentLegacyMongoId || attempt.studentId;
  if (String(ownerExternalId) !== String(studentExternalId)) {
    throw forbidden('You do not have permission to view this quiz attempt');
  }
  return toQuizAttemptResponse(attempt);
}
