import { assertObjectId } from '../../utils/objectId.js';
import { escapeSqlLikePattern, resolvePgExecutor } from '../../utils/pgRepositoryUtils.js';
import { assertUuid } from '../../utils/uuid.js';
import { ROLES } from '../identity/identity.constants.js';

const PROFILE_SELECT = `
  u.id,
  u.legacy_mongo_id AS "legacyMongoId",
  u.username,
  u.name,
  u.bio,
  u.role,
  u.created_at AS "createdAt",
  (
    SELECT COUNT(*)::int
    FROM student_follows sf
    INNER JOIN users f ON f.id = sf.follower_id
    WHERE sf.following_id = u.id
      AND f.role = 'STUDENT'
      AND f.blocked = FALSE
  ) AS "followersCount",
  (
    SELECT COUNT(*)::int
    FROM student_follows sf
    INNER JOIN users fg ON fg.id = sf.following_id
    WHERE sf.follower_id = u.id
      AND fg.role = 'STUDENT'
      AND fg.blocked = FALSE
  ) AS "followingCount",
  (u.id = $1::uuid) AS "isOwnProfile",
  CASE
    WHEN u.id = $1::uuid THEN FALSE
    ELSE EXISTS (
      SELECT 1
      FROM student_follows sf
      WHERE sf.follower_id = $1::uuid
        AND sf.following_id = u.id
    )
  END AS "isFollowing",
  (
    SELECT COUNT(*)::int
    FROM discussion_posts dp
    WHERE dp.author_id = u.id
      AND dp.deleted_at IS NULL
      AND dp.moderation_status = 'ACTIVE'::content_moderation_status
      AND (
        dp.scope = 'GENERAL'::discussion_scope
        OR EXISTS (
          SELECT 1
          FROM enrollments e
          WHERE e.student_id = $1::uuid
            AND e.subject_id = dp.subject_id
            AND e.status IN ('ENROLLED', 'IN_PROGRESS', 'COMPLETED')
        )
      )
  ) AS "postsCount"
`;

async function findActiveStudentProfile(whereClause, viewerPgId, filterValue, { executor } = {}) {
  assertUuid(viewerPgId, 'viewerPgId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      SELECT ${PROFILE_SELECT}
      FROM users u
      WHERE ${whereClause}
        AND u.role = $3
        AND u.blocked = FALSE
      LIMIT 1
    `,
    [viewerPgId, filterValue, ROLES.STUDENT]
  );

  return result.rows[0] ?? null;
}

export async function findActiveStudentProfileByPgId(targetPgId, viewerPgId, options = {}) {
  assertUuid(targetPgId, 'targetPgId');
  return findActiveStudentProfile('u.id = $2::uuid', viewerPgId, targetPgId, options);
}

export async function findActiveStudentProfileByExternalId(
  targetExternalId,
  viewerPgId,
  options = {}
) {
  assertObjectId(targetExternalId, 'studentId');
  return findActiveStudentProfile('u.legacy_mongo_id = $2', viewerPgId, targetExternalId, options);
}

export async function updateActiveStudentProfileByPgId(
  studentPgId,
  { name, bio },
  { executor } = {}
) {
  assertUuid(studentPgId, 'studentPgId');
  const db = resolvePgExecutor(executor);
  const assignments = [];
  const params = [studentPgId];

  if (name !== undefined) {
    params.push(String(name).trim());
    assignments.push(`name = $${params.length}`);
  }
  if (bio !== undefined) {
    params.push(String(bio).trim());
    assignments.push(`bio = $${params.length}`);
  }

  if (assignments.length > 0) {
    await db.query(
      `
        UPDATE users
        SET ${assignments.join(', ')}
        WHERE id = $1::uuid
          AND role = $${params.length + 1}
          AND blocked = FALSE
      `,
      [...params, ROLES.STUDENT]
    );
  }

  return findActiveStudentProfileByPgId(studentPgId, studentPgId, { executor });
}

export async function searchActiveStudentProfiles(
  { viewerPgId, q = '', limit = 15, cursor = null },
  { executor } = {}
) {
  assertUuid(viewerPgId, 'viewerPgId');
  const db = resolvePgExecutor(executor);
  const trimmedQ = String(q ?? '').trim();
  const likePattern = trimmedQ ? `%${escapeSqlLikePattern(trimmedQ)}%` : null;

  const result = await db.query(
    `
      SELECT ${PROFILE_SELECT}
      FROM users u
      WHERE u.role = $2
        AND u.blocked = FALSE
        AND (
          $3::text IS NULL
          OR u.username ILIKE $3 ESCAPE E'\\\\'
          OR u.name ILIKE $3 ESCAPE E'\\\\'
        )
        AND (
          $4::text IS NULL
          OR (LOWER(u.username), u.id) > ($4::text, $5::uuid)
        )
      ORDER BY LOWER(u.username) ASC, u.id ASC
      LIMIT $6
    `,
    [
      viewerPgId,
      ROLES.STUDENT,
      likePattern,
      cursor?.sortKey ?? null,
      cursor?.id ?? null,
      limit + 1,
    ]
  );

  return result.rows;
}

export const socialProfileRepository = {
  findActiveStudentProfileByPgId,
  findActiveStudentProfileByExternalId,
  updateActiveStudentProfileByPgId,
  searchActiveStudentProfiles,
};
