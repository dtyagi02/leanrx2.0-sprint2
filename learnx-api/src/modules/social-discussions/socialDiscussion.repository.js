import {
  escapeSqlLikePattern,
  resolvePgExecutor,
  translatePgConstraintError,
} from '../../utils/pgRepositoryUtils.js';
import { assertUuid } from '../../utils/uuid.js';
import { ROLES } from '../identity/identity.constants.js';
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
  p.moderation_status AS "moderationStatus",
  p.deleted_at AS "deletedAt",
  p.deleted_by AS "deletedBy",
  (
    SELECT COUNT(*)::int
    FROM discussion_comments dc
    LEFT JOIN discussion_comments parent_dc ON parent_dc.id = dc.parent_comment_id
    WHERE dc.post_id = p.id
      AND dc.deleted_at IS NULL
      AND dc.moderation_status = 'ACTIVE'::content_moderation_status
      AND (
        dc.parent_comment_id IS NULL
        OR (
          parent_dc.deleted_at IS NULL
          AND parent_dc.moderation_status = 'ACTIVE'::content_moderation_status
        )
      )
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
  {
    feed = null,
    scope,
    subjectPgId = null,
    authorPgId = null,
    viewerPgId = null,
    q = '',
    limit = 20,
    cursor = null,
  },
  { executor } = {}
) {
  const resolvedFeed =
    feed || (scope === DISCUSSION_SCOPES.SUBJECT ? 'subject' : 'general');
  assertUuid(viewerPgId, 'viewerPgId');
  const db = resolvePgExecutor(executor);
  const params = [viewerPgId, ELIGIBLE_DISCUSSION_ENROLLMENT_STATUSES];
  const conditions = [
    'p.deleted_at IS NULL',
    "p.moderation_status = 'ACTIVE'::content_moderation_status",
  ];

  if (resolvedFeed === 'general') {
    conditions.push("p.scope = 'GENERAL'::discussion_scope");
    conditions.push(`(p.author_id IS NULL OR (a.role = '${ROLES.STUDENT}' AND a.blocked = FALSE))`);
  } else if (resolvedFeed === 'subject') {
    assertUuid(subjectPgId, 'subjectPgId');
    params.push(subjectPgId);
    conditions.push("p.scope = 'SUBJECT'::discussion_scope");
    conditions.push(`p.subject_id = $${params.length}::uuid`);
    conditions.push(`(p.author_id IS NULL OR (a.role = '${ROLES.STUDENT}' AND a.blocked = FALSE))`);
  } else if (resolvedFeed === 'following') {
    conditions.push('p.author_id IS NOT NULL');
    conditions.push(`a.role = '${ROLES.STUDENT}'`);
    conditions.push('a.blocked = FALSE');
    conditions.push(
      'EXISTS (SELECT 1 FROM student_follows sf WHERE sf.follower_id = $1::uuid AND sf.following_id = p.author_id)'
    );
    conditions.push(
      "(p.scope = 'GENERAL'::discussion_scope OR EXISTS (SELECT 1 FROM viewer_enrollments ve WHERE ve.subject_id = p.subject_id))"
    );
  } else if (resolvedFeed === 'author') {
    assertUuid(authorPgId, 'authorPgId');
    params.push(authorPgId);
    conditions.push('p.author_id IS NOT NULL');
    conditions.push(`p.author_id = $${params.length}::uuid`);
    conditions.push(`a.role = '${ROLES.STUDENT}'`);
    conditions.push('a.blocked = FALSE');
    conditions.push(
      "(p.scope = 'GENERAL'::discussion_scope OR EXISTS (SELECT 1 FROM viewer_enrollments ve WHERE ve.subject_id = p.subject_id))"
    );
  } else {
    throw new Error(`Unsupported feed mode: ${resolvedFeed}`);
  }

  const trimmedQ = String(q ?? '').trim();
  if (trimmedQ) {
    params.push(`%${escapeSqlLikePattern(trimmedQ)}%`);
    const qParam = params.length;
    conditions.push(
      `(p.title ILIKE $${qParam} ESCAPE E'\\\\' OR p.body ILIKE $${qParam} ESCAPE E'\\\\')`
    );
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
      WITH viewer_enrollments AS (
        SELECT subject_id
        FROM enrollments
        WHERE student_id = $1::uuid
          AND status = ANY($2::enrollment_status[])
      ),
      page_posts AS (
        SELECT p.id
        FROM discussion_posts p
        LEFT JOIN users a ON a.id = p.author_id
        WHERE ${conditions.join(' AND ')}
        ORDER BY p.created_at DESC, p.id DESC
        LIMIT $${limitParam}
      )
      SELECT ${POST_SELECT}
      FROM page_posts pp
      INNER JOIN discussion_posts p ON p.id = pp.id
      LEFT JOIN users a ON a.id = p.author_id
      LEFT JOIN subjects s ON s.id = p.subject_id
      ORDER BY p.created_at DESC, p.id DESC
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

  if (assignments.length === 0) {
    return null;
  }

  const result = await db.query(
    `
      UPDATE discussion_posts
      SET ${assignments.join(', ')}
      WHERE id = $1::uuid
        AND deleted_at IS NULL
        AND moderation_status = 'ACTIVE'::content_moderation_status
    `,
    params
  );

  if (result.rowCount === 0) {
    return null;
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
