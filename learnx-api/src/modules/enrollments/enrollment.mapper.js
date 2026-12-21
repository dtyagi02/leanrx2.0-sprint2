import { getExternalEntityId } from '../../utils/pgRepositoryUtils.js';

export function mapEnrollmentRow(row) {
  if (!row) return null;
  const record = {
    id: row.id,
    legacyMongoId: row.legacy_mongo_id ?? null,
    studentId: row.student_id,
    studentLegacyMongoId: row.student_legacy_mongo_id ?? null,
    subjectId: row.subject_id,
    subjectLegacyMongoId: row.subject_legacy_mongo_id ?? null,
    status: row.status,
    enrolledAt: row.enrolled_at,
    completedAt: row.completed_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };

  if (row.student_username !== undefined) {
    record.student = {
      id: row.student_legacy_mongo_id || row.student_id,
      username: row.student_username,
      name: row.student_name ?? '',
      role: row.student_role,
      blocked: Boolean(row.student_blocked),
    };
  }

  return record;
}

export function toEnrollmentBaseResponse(enrollment) {
  if (!enrollment) return null;
  return {
    id: getExternalEntityId(enrollment),
    studentId: enrollment.studentLegacyMongoId || enrollment.studentId,
    subjectId: enrollment.subjectLegacyMongoId || enrollment.subjectId,
    status: enrollment.status,
    enrolledAt: enrollment.enrolledAt,
    completedAt: enrollment.completedAt ?? null,
    createdAt: enrollment.createdAt,
    updatedAt: enrollment.updatedAt,
  };
}
