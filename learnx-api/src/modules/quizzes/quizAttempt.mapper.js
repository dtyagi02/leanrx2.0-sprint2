import { getExternalEntityId } from '../../utils/pgRepositoryUtils.js';

export function mapQuizAttemptRow(row, topicScores = [], questionResults = []) {
  if (!row) return null;
  return {
    id: row.id,
    legacyMongoId: row.legacy_mongo_id ?? null,
    studentId: row.student_id,
    studentLegacyMongoId: row.student_legacy_mongo_id ?? null,
    subjectId: row.subject_id,
    subjectLegacyMongoId: row.subject_legacy_mongo_id ?? null,
    topicId: row.topic_id ?? null,
    topicLegacyMongoId: row.topic_legacy_mongo_id ?? null,
    originalTopicId: row.original_topic_id ?? null,
    quizType: row.quiz_type,
    score: Number(row.score),
    total: Number(row.total),
    correctCount: Number(row.correct_count),
    incorrectCount: Number(row.incorrect_count),
    date: row.attempted_at,
    topicScores: topicScores.map((ts) => ({
      id: ts.id,
      topicId: ts.topic_id ?? null,
      topicLegacyMongoId: ts.topic_legacy_mongo_id ?? null,
      originalTopicId: ts.original_topic_id,
      correct: Number(ts.correct),
      total: Number(ts.total),
      score: Number(ts.score),
      position: Number(ts.position),
    })),
    questionResults: questionResults.map((qr) => ({
      id: qr.id,
      questionId: qr.question_id ?? null,
      questionLegacyMongoId: qr.question_legacy_mongo_id ?? null,
      originalQuestionId: qr.original_question_id,
      subjectId: qr.subject_id,
      subjectLegacyMongoId: qr.subject_legacy_mongo_id ?? null,
      topicId: qr.topic_id ?? null,
      topicLegacyMongoId: qr.topic_legacy_mongo_id ?? null,
      originalTopicId: qr.original_topic_id,
      questionText: qr.question_text ?? null,
      options: Array.isArray(qr.options) ? qr.options : null,
      selectedAnswer: Number(qr.selected_answer),
      correctAnswer: Number(qr.correct_answer),
      correct: Boolean(qr.is_correct),
      explanation: qr.explanation ?? '',
      position: Number(qr.position),
    })),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Maps a mapped PostgreSQL QuizAttempt entity into the REST & GraphQL API
 * representation, preserving immutable snapshot fields (`question`, `options`,
 * answers, correctness, explanation, original IDs) even if the source topic
 * or question was edited or deleted.
 */
export function toQuizAttemptResponse(attempt) {
  if (!attempt) return null;
  const resolvedTopicId =
    attempt.quizType === 'SUBJECT'
      ? null
      : attempt.topicLegacyMongoId || attempt.originalTopicId || attempt.topicId || null;

  return {
    id: getExternalEntityId(attempt),
    studentId: attempt.studentLegacyMongoId || attempt.studentId,
    subjectId: attempt.subjectLegacyMongoId || attempt.subjectId,
    topicId: resolvedTopicId,
    quizType: attempt.quizType,
    score: attempt.score,
    percentage: attempt.score,
    total: attempt.total,
    correctCount: attempt.correctCount,
    incorrectCount: attempt.incorrectCount,
    date: attempt.date,
    topicScores: (attempt.topicScores || []).map((ts) => ({
      topicId: ts.topicLegacyMongoId || ts.originalTopicId || ts.topicId,
      correct: ts.correct,
      total: ts.total,
      score: ts.score,
    })),
    questionResults: (attempt.questionResults || []).map((qr) => ({
      questionId: qr.questionLegacyMongoId || qr.originalQuestionId || qr.questionId,
      subjectId: qr.subjectLegacyMongoId || qr.subjectId,
      topicId: qr.topicLegacyMongoId || qr.originalTopicId || qr.topicId,
      question: qr.questionText ?? null,
      options: qr.options ?? null,
      selectedAnswer: qr.selectedAnswer,
      correctAnswer: qr.correctAnswer,
      correct: Boolean(qr.correct),
      explanation: qr.explanation ?? '',
    })),
    createdAt: attempt.createdAt,
    updatedAt: attempt.updatedAt,
  };
}
