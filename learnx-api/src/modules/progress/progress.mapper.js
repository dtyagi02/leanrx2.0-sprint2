import { getExternalEntityId } from '../../utils/pgRepositoryUtils.js';

export function mapLessonProgressRow(row, completedResources = []) {
  if (!row) return null;
  return {
    id: row.id,
    legacyMongoId: row.legacy_mongo_id ?? null,
    studentId: row.student_id,
    studentLegacyMongoId: row.student_legacy_mongo_id ?? null,
    enrollmentId: row.enrollment_id,
    enrollmentLegacyMongoId: row.enrollment_legacy_mongo_id ?? null,
    subjectId: row.subject_id,
    subjectLegacyMongoId: row.subject_legacy_mongo_id ?? null,
    topicId: row.topic_id,
    topicLegacyMongoId: row.topic_legacy_mongo_id ?? null,
    completedResourceIds: completedResources.map(
      (item) => item.resourceLegacyMongoId || item.resourceId
    ),
    completedResourcePgIds: completedResources.map((item) => item.resourceId),
    completed: Boolean(row.completed),
    completedAt: row.completed_at ?? null,
    lastAccessedAt: row.last_accessed_at,
    bestQuizScore: row.best_quiz_score == null ? null : Number(row.best_quiz_score),
    lastQuizScore: row.last_quiz_score == null ? null : Number(row.last_quiz_score),
    quizPassed: Boolean(row.quiz_passed),
    lastQuizAt: row.last_quiz_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toLessonProgressResponse(progress) {
  if (!progress) return null;
  return {
    id: getExternalEntityId(progress),
    studentId: progress.studentLegacyMongoId || progress.studentId,
    enrollmentId: progress.enrollmentLegacyMongoId || progress.enrollmentId,
    subjectId: progress.subjectLegacyMongoId || progress.subjectId,
    topicId: progress.topicLegacyMongoId || progress.topicId,
    completedResourceIds: (progress.completedResourceIds || []).map(String),
    completed: Boolean(progress.completed),
    completedAt: progress.completedAt ?? null,
    lastAccessedAt: progress.lastAccessedAt,
    bestQuizScore: progress.bestQuizScore ?? null,
    lastQuizScore: progress.lastQuizScore ?? null,
    quizPassed: Boolean(progress.quizPassed),
    lastQuizAt: progress.lastQuizAt ?? null,
    createdAt: progress.createdAt,
    updatedAt: progress.updatedAt,
  };
}
