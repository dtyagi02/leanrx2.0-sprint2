import { assertObjectId } from '../../utils/objectId.js';
import {
  resolvePgExecutor,
  translatePgConstraintError,
} from '../../utils/pgRepositoryUtils.js';
import { assertUuid } from '../../utils/uuid.js';
import { ENROLLMENT_STATUSES } from './enrollment.constants.js';
import { mapEnrollmentRow } from './enrollment.mapper.js';

const ENROLLMENT_SELECT = `
  e.id,
  e.legacy_mongo_id,
  e.student_id,
  u.legacy_mongo_id AS student_legacy_mongo_id,
  e.subject_id,
  s.legacy_mongo_id AS subject_legacy_mongo_id,
  e.status,
  e.enrolled_at,
  e.completed_at,
  e.created_at,
  e.updated_at
`;

const ENROLLMENT_SELECT_WITH_STUDENT = `
  ${ENROLLMENT_SELECT},
  u.username AS student_username,
  u.name AS student_name,
  u.role AS student_role,
  u.blocked AS student_blocked
`;

const ENROLLMENT_FROM = `
  FROM enrollments e
  INNER JOIN users u ON u.id = e.student_id
  INNER JOIN subjects s ON s.id = e.subject_id
`;

const UNIQUE_MESSAGES = {
  uq_enrollments_student_subject: 'Student is already enrolled in this subject',
  legacy_mongo_id: 'An enrollment with this legacy MongoDB ID already exists',
};

export async function createEnrollment(
  {
    studentId,
    subjectId,
    status = ENROLLMENT_STATUSES.ENROLLED,
    enrolledAt = new Date(),
    completedAt = null,
    legacyMongoId = null,
  },
  { executor } = {}
) {
  assertUuid(studentId, 'studentId');
  assertUuid(subjectId, 'subjectId');
  if (legacyMongoId !== null && legacyMongoId !== undefined) {
    assertObjectId(legacyMongoId, 'legacyMongoId');
  }

  const db = resolvePgExecutor(executor);
  try {
    const inserted = await db.query(
      `
        INSERT INTO enrollments (
          legacy_mongo_id, student_id, subject_id, status, enrolled_at, completed_at
        )
        VALUES ($1, $2, $3, $4, $5, $6)
        RETURNING id
      `,
      [legacyMongoId ?? null, studentId, subjectId, status, enrolledAt, completedAt]
    );
    return findById(inserted.rows[0].id, { executor: db });
  } catch (err) {
    throw translatePgConstraintError(err, UNIQUE_MESSAGES);
  }
}

export async function findById(id, { executor } = {}) {
  assertUuid(id, 'enrollmentId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `SELECT ${ENROLLMENT_SELECT} ${ENROLLMENT_FROM} WHERE e.id = $1 LIMIT 1`,
    [id]
  );
  return mapEnrollmentRow(result.rows[0]);
}

export async function lockByIdForUpdate(id, { executor } = {}) {
  assertUuid(id, 'enrollmentId');
  const db = resolvePgExecutor(executor);
  await db.query('SELECT id FROM enrollments WHERE id = $1 FOR UPDATE', [id]);
  return findById(id, { executor: db });
}

export async function findByLegacyMongoId(legacyMongoId, { executor } = {}) {
  assertObjectId(legacyMongoId, 'enrollmentId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `SELECT ${ENROLLMENT_SELECT} ${ENROLLMENT_FROM} WHERE e.legacy_mongo_id = $1 LIMIT 1`,
    [legacyMongoId]
  );
  return mapEnrollmentRow(result.rows[0]);
}

export async function findByStudentAndSubject(studentId, subjectId, { executor } = {}) {
  assertUuid(studentId, 'studentId');
  assertUuid(subjectId, 'subjectId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      SELECT ${ENROLLMENT_SELECT} ${ENROLLMENT_FROM}
      WHERE e.student_id = $1 AND e.subject_id = $2
      LIMIT 1
    `,
    [studentId, subjectId]
  );
  return mapEnrollmentRow(result.rows[0]);
}

export async function findByStudentId(studentId, { executor } = {}) {
  assertUuid(studentId, 'studentId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      SELECT ${ENROLLMENT_SELECT} ${ENROLLMENT_FROM}
      WHERE e.student_id = $1
      ORDER BY e.enrolled_at DESC, e.legacy_mongo_id DESC NULLS LAST, e.id DESC
    `,
    [studentId]
  );
  return result.rows.map(mapEnrollmentRow);
}

export async function findBySubjectIdWithStudents(subjectId, { executor } = {}) {
  assertUuid(subjectId, 'subjectId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      SELECT ${ENROLLMENT_SELECT_WITH_STUDENT} ${ENROLLMENT_FROM}
      WHERE e.subject_id = $1
      ORDER BY e.enrolled_at DESC, e.legacy_mongo_id DESC NULLS LAST, e.id DESC
    `,
    [subjectId]
  );
  return result.rows.map(mapEnrollmentRow);
}

export async function findBySubjectId(subjectId, { executor } = {}) {
  assertUuid(subjectId, 'subjectId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      SELECT ${ENROLLMENT_SELECT} ${ENROLLMENT_FROM}
      WHERE e.subject_id = $1
      ORDER BY e.enrolled_at DESC, e.id DESC
    `,
    [subjectId]
  );
  return result.rows.map(mapEnrollmentRow);
}

export async function getEnrolledSubjectsForStudent(studentId, { executor } = {}) {
  assertUuid(studentId, 'studentId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      SELECT e.subject_id, s.legacy_mongo_id AS subject_legacy_mongo_id
      FROM enrollments e
      INNER JOIN subjects s ON s.id = e.subject_id
      WHERE e.student_id = $1
    `,
    [studentId]
  );
  return result.rows.map((r) => ({
    pgId: r.subject_id,
    externalId: r.subject_legacy_mongo_id || r.subject_id,
  }));
}

export async function updateStatusById(id, { status, completedAt }, { executor } = {}) {
  assertUuid(id, 'enrollmentId');
  const db = resolvePgExecutor(executor);
  const updated = await db.query(
    `
      UPDATE enrollments
      SET status = $2,
          completed_at = $3
      WHERE id = $1
      RETURNING id
    `,
    [id, status, completedAt ?? null]
  );
  if (updated.rows.length === 0) return null;
  return findById(id, { executor: db });
}

export async function aggregateCountsBySubject({ executor } = {}) {
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      SELECT
        e.subject_id,
        s.legacy_mongo_id AS subject_legacy_mongo_id,
        COUNT(*)::int AS enrolled_count,
        COUNT(*) FILTER (WHERE e.status = 'COMPLETED')::int AS completed_count
      FROM enrollments e
      INNER JOIN subjects s ON s.id = e.subject_id
      GROUP BY e.subject_id, s.legacy_mongo_id
    `
  );
  return result.rows.map((row) => ({
    subjectId: row.subject_legacy_mongo_id || row.subject_id,
    subjectPgId: row.subject_id,
    enrolledCount: Number(row.enrolled_count ?? 0),
    completedCount: Number(row.completed_count ?? 0),
  }));
}

export async function countAll({ executor } = {}) {
  const db = resolvePgExecutor(executor);
  const result = await db.query('SELECT COUNT(*)::int AS total FROM enrollments');
  return Number(result.rows[0]?.total ?? 0);
}

export async function insertBackfilled(
  {
    legacyMongoId,
    studentId,
    subjectId,
    status = ENROLLMENT_STATUSES.ENROLLED,
    enrolledAt = new Date(),
    completedAt = null,
    createdAt = new Date(),
    updatedAt = createdAt,
  },
  { executor } = {}
) {
  assertObjectId(legacyMongoId, 'legacyMongoId');
  assertUuid(studentId, 'studentId');
  assertUuid(subjectId, 'subjectId');
  const db = resolvePgExecutor(executor);
  const existing = await findByLegacyMongoId(legacyMongoId, { executor: db });
  if (existing) {
    return { status: 'skipped_existing', record: existing };
  }

  try {
    const result = await db.query(
      `
        INSERT INTO enrollments (
          legacy_mongo_id,
          student_id,
          subject_id,
          status,
          enrolled_at,
          completed_at,
          created_at,
          updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        RETURNING id
      `,
      [
        legacyMongoId,
        studentId,
        subjectId,
        status,
        enrolledAt,
        completedAt ?? null,
        createdAt,
        updatedAt,
      ]
    );
    const inserted = await findById(result.rows[0].id, { executor: db });
    return { status: 'inserted', record: inserted };
  } catch (err) {
    throw translatePgConstraintError(err, UNIQUE_MESSAGES);
  }
}

export const enrollmentRepository = {
  createEnrollment,
  findById,
  lockByIdForUpdate,
  findByLegacyMongoId,
  findByStudentAndSubject,
  findByStudentId,
  findBySubjectId,
  findBySubjectIdWithStudents,
  getEnrolledSubjectsForStudent,
  updateStatusById,
  aggregateCountsBySubject,
  countAll,
  insertBackfilled,
};
