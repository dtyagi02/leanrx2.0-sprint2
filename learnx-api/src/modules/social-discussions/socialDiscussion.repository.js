import { resolvePgExecutor, translatePgConstraintError } from '../../utils/pgRepositoryUtils.js';
import { assertUuid } from '../../utils/uuid.js';
import {
  DISCUSSION_SCOPES,
  ELIGIBLE_DISCUSSION_ENROLLMENT_STATUSES,
} from './socialDiscussion.constants.js';

const POST_SELECT = `
  p.id,
  p.author_id AS "authorId",
  a.legacy_mongo_id AS "authorLegacyMongoId",
  a.username AS "authorUsername",
  a.name AS "authorName",
  p.scope,
  p.subject_id AS "subjectId",
  s.legacy_mongo_id AS "subjectLegacyMongoId",
  s.name AS "subjectName",
  s.difficulty AS "subjectDifficulty",
  COALESCE(s.is_archived, FALSE) AS "subjectIsArchived",
  p.title,
  p.body,
  p.deleted_at AS "deletedAt",
  p.deleted_by AS "deletedBy",
  (
    SELECT COUNT(*)::int
    FROM discussion_comments dc
    WHERE dc.post_id = p.id
      AND dc.deleted_at IS NULL
  ) AS "commentsCount",
  (
    SELECT COUNT(*)::int
    FROM discussion_post_likes dpl
    WHERE dpl.post_id = p.id
  ) AS "likesCount",
  CASE
    WHEN $1::uuid IS NULL THEN FALSE
    ELSE EXISTS (
      SELECT 1
      FROM discussion_post_likes dpl_me
      WHERE dpl_me.post_id = p.id
        AND dpl_me.user_id = $1::uuid
    )
  END AS "likedByMe",
  p.created_at AS "createdAt",
  to_char(p.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "cursorCreatedAt",
  p.updated_at AS "updatedAt"
`;

const POST_FROM = `
  FROM discussion_posts p
  LEFT JOIN users a ON a.id = p.author_id
  LEFT JOIN subjects s ON s.id = p.subject_id
`;

export async function findEligibleEnrollment(studentPgId, subjectPgId, { executor } = {}) {
  assertUuid(studentPgId, 'studentPgId');
  assertUuid(subjectPgId, 'subjectPgId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      SELECT id, status
      FROM enrollments
      WHERE student_id = $1::uuid
        AND subject_id = $2::uuid
        AND status = ANY($3::enrollment_status[])
      LIMIT 1
    `,
    [studentPgId, subjectPgId, ELIGIBLE_DISCUSSION_ENROLLMENT_STATUSES]
  );
  return result.rows[0] ?? null;
}

export async function createPost(
  { authorPgId, scope, subjectPgId = null, title, body },
  { executor } = {}
) {
  assertUuid(authorPgId, 'authorPgId');
  if (subjectPgId !== null && subjectPgId !== undefined) {
    assertUuid(subjectPgId, 'subjectPgId');
  }
  const db = resolvePgExecutor(executor);
  try {
    const inserted = await db.query(
      `
        INSERT INTO discussion_posts (author_id, scope, subject_id, title, body)
        VALUES ($1::uuid, $2::discussion_scope, $3::uuid, $4, $5)
        RETURNING id
      `,
      [authorPgId, scope, subjectPgId ?? null, String(title).trim(), String(body).trim()]
    );
    return findPostWithSubjectById(inserted.rows[0].id, {
      executor: db,
      viewerPgId: authorPgId,
    });
  } catch (err) {
    throw translatePgConstraintError(err);
  }
}

export async function lockPostByIdForUpdate(postPgId, { executor } = {}) {
  assertUuid(postPgId, 'postId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    'SELECT id FROM discussion_posts WHERE id = $1::uuid LIMIT 1 FOR UPDATE',
    [postPgId]
  );
  return result.rows[0]?.id ?? null;
}

export async function lockPostByIdForShare(postPgId, { executor } = {}) {
  assertUuid(postPgId, 'postId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    'SELECT id FROM discussion_posts WHERE id = $1::uuid LIMIT 1 FOR SHARE',
    [postPgId]
  );
  return result.rows[0]?.id ?? null;
}

export async function findPostWithSubjectById(
  postPgId,
  { executor, viewerPgId = null } = {}
) {
  assertUuid(postPgId, 'postId');
  if (viewerPgId !== null && viewerPgId !== undefined) {
    assertUuid(viewerPgId, 'viewerPgId');
  }
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      SELECT ${POST_SELECT}
      ${POST_FROM}
      WHERE p.id = $2::uuid
      LIMIT 1
    `,
    [viewerPgId ?? null, postPgId]
  );
  return result.rows[0] ?? null;
}

export async function listPostsByFeed(
  { scope, subjectPgId = null, viewerPgId = null, limit = 20, cursor = null },
  { executor } = {}
) {
  if (scope === DISCUSSION_SCOPES.SUBJECT) {
    assertUuid(subjectPgId, 'subjectPgId');
  }
  if (viewerPgId !== null && viewerPgId !== undefined) {
    assertUuid(viewerPgId, 'viewerPgId');
  }
  const db = resolvePgExecutor(executor);
  const params = [viewerPgId ?? null, scope];
  const conditions = ['p.scope = $2::discussion_scope', 'p.deleted_at IS NULL'];

  if (scope === DISCUSSION_SCOPES.SUBJECT) {
    params.push(subjectPgId);
    conditions.push(`p.subject_id = $${params.length}::uuid`);
  }

  if (cursor) {
    params.push(cursor.createdAt, cursor.id);
    const createdAtParam = params.length - 1;
    const idParam = params.length;
    conditions.push(`(p.created_at, p.id) < ($${createdAtParam}::timestamptz, $${idParam}::uuid)`);
  }

  params.push(limit + 1);
  const limitParam = params.length;

  const result = await db.query(
    `
      SELECT ${POST_SELECT}
      ${POST_FROM}
      WHERE ${conditions.join(' AND ')}
      ORDER BY p.created_at DESC, p.id DESC
      LIMIT $${limitParam}
    `,
    params
  );

  return result.rows;
}

export async function updatePostById(
  postPgId,
  { title, body },
  { executor, viewerPgId = null } = {}
) {
  assertUuid(postPgId, 'postId');
  const db = resolvePgExecutor(executor);
  const assignments = [];
  const params = [postPgId];

  if (title !== undefined) {
    params.push(String(title).trim());
    assignments.push(`title = $${params.length}`);
  }
  if (body !== undefined) {
    params.push(String(body).trim());
    assignments.push(`body = $${params.length}`);
  }

  if (assignments.length > 0) {
    await db.query(
      `
        UPDATE discussion_posts
        SET ${assignments.join(', ')}
        WHERE id = $1::uuid
          AND deleted_at IS NULL
      `,
      params
    );
  }

  return findPostWithSubjectById(postPgId, { executor: db, viewerPgId });
}

export async function insertPostLike(postPgId, userPgId, { executor } = {}) {
  assertUuid(postPgId, 'postId');
  assertUuid(userPgId, 'userPgId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      INSERT INTO discussion_post_likes (post_id, user_id)
      VALUES ($1::uuid, $2::uuid)
      ON CONFLICT (post_id, user_id) DO NOTHING
    `,
    [postPgId, userPgId]
  );
  return result.rowCount > 0;
}

export async function deletePostLike(postPgId, userPgId, { executor } = {}) {
  assertUuid(postPgId, 'postId');
  assertUuid(userPgId, 'userPgId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      DELETE FROM discussion_post_likes
      WHERE post_id = $1::uuid
        AND user_id = $2::uuid
    `,
    [postPgId, userPgId]
  );
  return result.rowCount > 0;
}

export async function countPostLikes(postPgId, { executor } = {}) {
  assertUuid(postPgId, 'postId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    'SELECT COUNT(*)::int AS count FROM discussion_post_likes WHERE post_id = $1::uuid',
    [postPgId]
  );
  return Number(result.rows[0]?.count ?? 0);
}

export async function softDeletePostById(postPgId, deletedByPgId, { executor } = {}) {
  assertUuid(postPgId, 'postId');
  assertUuid(deletedByPgId, 'deletedByPgId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      UPDATE discussion_posts
      SET deleted_at = NOW(),
          deleted_by = $2::uuid
      WHERE id = $1::uuid
        AND deleted_at IS NULL
      RETURNING id, deleted_at AS "deletedAt"
    `,
    [postPgId, deletedByPgId]
  );
  return result.rows[0] ?? null;
}

export const socialDiscussionRepository = {
  findEligibleEnrollment,
  createPost,
  lockPostByIdForUpdate,
  lockPostByIdForShare,
  findPostWithSubjectById,
  listPostsByFeed,
  updatePostById,
  softDeletePostById,
  insertPostLike,
  deletePostLike,
  countPostLikes,
};
