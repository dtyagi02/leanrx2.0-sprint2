import { getExternalEntityId } from '../../utils/pgRepositoryUtils.js';
import { ROLES } from '../identity/identity.constants.js';

export function mapQuestionRow(row, { includeAnswerFields = false } = {}) {
  if (!row) return null;
  const question = {
    id: row.id,
    legacyMongoId: row.legacy_mongo_id ?? null,
    subjectId: row.subject_id,
    subjectLegacyMongoId: row.subject_legacy_mongo_id ?? null,
    topicId: row.topic_id,
    topicLegacyMongoId: row.topic_legacy_mongo_id ?? null,
    question: row.question,
    options: Array.isArray(row.options) ? row.options : [],
    difficulty: row.difficulty ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };

  if (includeAnswerFields) {
    question.correctAnswer = Number(row.correct_answer);
    question.explanation = row.explanation ?? '';
  }

  return question;
}

/**
 * Serializes a Question domain record for HTTP or GraphQL responses while
 * enforcing defense-in-depth projection: correctAnswer and explanation are
 * exposed ONLY when role === 'ADMIN'.
 */
export function serializeQuestionForRole(questionDoc, role = ROLES.STUDENT) {
  if (!questionDoc) return null;
  const plain =
    typeof questionDoc.toJSON === 'function'
      ? questionDoc.toJSON()
      : {
          id: getExternalEntityId(questionDoc),
          subjectId: questionDoc.subjectLegacyMongoId || questionDoc.subjectId,
          topicId: questionDoc.topicLegacyMongoId || questionDoc.topicId,
          question: questionDoc.question,
          options: questionDoc.options,
          ...(questionDoc.correctAnswer !== undefined
            ? { correctAnswer: questionDoc.correctAnswer }
            : {}),
          ...(questionDoc.explanation !== undefined
            ? { explanation: questionDoc.explanation }
            : {}),
          difficulty: questionDoc.difficulty ?? null,
          createdAt: questionDoc.createdAt,
          updatedAt: questionDoc.updatedAt,
        };

  if (role === ROLES.ADMIN) {
    return plain;
  }

  const { correctAnswer: _correctAnswer, explanation: _explanation, ...studentView } = plain;
  return studentView;
}
