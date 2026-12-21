import { resolvePgExecutor, translatePgConstraintError } from '../../utils/pgRepositoryUtils.js';
import { assertUuid } from '../../utils/uuid.js';

const COMMENT_SELECT = `
  c.id,
  c.post_id AS "postId",
  c.parent_comment_id AS "parentCommentId",
  c.author_id AS "authorId",
  a.legacy_mongo_id AS "authorLegacyMongoId",
  a.username AS "authorUsername",
  a.name AS "authorName",
  c.body,
  c.moderation_status AS "moderationStatus",
  c.deleted_at AS "deletedAt",
  c.deleted_by AS "deletedBy",
  c.created_at AS "createdAt",
  to_char(c.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "cursorCreatedAt",
  c.updated_at AS "updatedAt"
`;

const COMMENT_WITH_CONTEXT_SELECT = `
  ${COMMENT_SELECT},
  p.scope AS "postScope",
  p.subject_id AS "postSubjectId",
  p.deleted_at AS "postDeletedAt",
  p.moderation_status AS "postModerationStatus",
  pc.deleted_at AS "parentDeletedAt",
  pc.moderation_status AS "parentModerationStatus",
  COALESCE(s.is_archived, FALSE) AS "subjectIsArchived"
`;

async function lockCommentById(commentPgId, lockMode, { executor } = {}) {
  assertUuid(commentPgId, 'commentId');
  const db = resolvePgExecutor(executor);
  const lockSql = lockMode === 'UPDATE' ? 'FOR UPDATE' : 'FOR SHARE';
  const result = await db.query(
    `SELECT id FROM discussion_comments WHERE id = $1::uuid LIMIT 1 ${lockSql}`,
    [commentPgId]
  );
  return result.rows[0]?.id ?? null;
}

export async function lockCommentByIdForShare(commentPgId, options = {}) {
  return lockCommentById(commentPgId, 'SHARE', options);
}

export async function lockCommentByIdForUpdate(commentPgId, options = {}) {
  return lockCommentById(commentPgId, 'UPDATE', options);
}

export async function findCommentWithContextById(commentPgId, { executor } = {}) {
  assertUuid(commentPgId, 'commentId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      SELECT ${COMMENT_WITH_CONTEXT_SELECT}
      FROM discussion_comments c
      LEFT JOIN users a ON a.id = c.author_id
      INNER JOIN discussion_posts p ON p.id = c.post_id
      LEFT JOIN discussion_comments pc ON pc.id = c.parent_comment_id
      LEFT JOIN subjects s ON s.id = p.subject_id
      WHERE c.id = $1::uuid
      LIMIT 1
    `,
    [commentPgId]
  );
  return result.rows[0] ?? null;
}

export async function createComment(
  { postPgId, parentCommentPgId = null, authorPgId, body },
  { executor } = {}
) {
  assertUuid(postPgId, 'postId');
  assertUuid(authorPgId, 'authorPgId');
  if (parentCommentPgId !== null && parentCommentPgId !== undefined) {
    assertUuid(parentCommentPgId, 'parentCommentId');
  }

  const db = resolvePgExecutor(executor);
  try {
    const inserted = await db.query(
      `
        INSERT INTO discussion_comments (post_id, parent_comment_id, author_id, body)
        VALUES ($1::uuid, $2::uuid, $3::uuid, $4)
        RETURNING id
      `,
      [postPgId, parentCommentPgId ?? null, authorPgId, String(body).trim()]
    );
    return findCommentWithContextById(inserted.rows[0].id, { executor: db });
  } catch (err) {
    throw translatePgConstraintError(err);
  }
}

export async function listTopLevelCommentsByPost(
  { postPgId, limit = 20, cursor = null },
  { executor } = {}
) {
  assertUuid(postPgId, 'postId');
  const db = resolvePgExecutor(executor);
  const params = [postPgId];
  const conditions = [
    'c.post_id = $1::uuid',
    'c.parent_comment_id IS NULL',
    'c.deleted_at IS NULL',
    "c.moderation_status = 'ACTIVE'::content_moderation_status",
  ];

  if (cursor) {
    params.push(cursor.createdAt, cursor.id);
    const createdAtParam = params.length - 1;
    const idParam = params.length;
    conditions.push(`(c.created_at, c.id) > ($${createdAtParam}::timestamptz, $${idParam}::uuid)`);
  }

  params.push(limit + 1);
  const limitParam = params.length;

  const result = await db.query(
    `
      SELECT ${COMMENT_SELECT}
      FROM discussion_comments c
      LEFT JOIN users a ON a.id = c.author_id
      WHERE ${conditions.join(' AND ')}
      ORDER BY c.created_at ASC, c.id ASC
      LIMIT $${limitParam}
    `,
    params
  );

  return result.rows;
}

export async function listRepliesByParentIds(parentCommentPgIds = [], { executor } = {}) {
  const uniqueIds = [...new Set(parentCommentPgIds.filter(Boolean))];
  if (uniqueIds.length === 0) return [];
  for (const id of uniqueIds) {
    assertUuid(id, 'parentCommentId');
  }

  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      SELECT ${COMMENT_SELECT}
      FROM discussion_comments c
      LEFT JOIN users a ON a.id = c.author_id
      INNER JOIN discussion_comments pc ON pc.id = c.parent_comment_id
      WHERE c.parent_comment_id = ANY($1::uuid[])
        AND c.deleted_at IS NULL
        AND c.moderation_status = 'ACTIVE'::content_moderation_status
        AND pc.deleted_at IS NULL
        AND pc.moderation_status = 'ACTIVE'::content_moderation_status
      ORDER BY c.parent_comment_id ASC, c.created_at ASC, c.id ASC
    `,
    [uniqueIds]
  );

  return result.rows;
}

export async function updateCommentBodyById(commentPgId, body, { executor } = {}) {
  assertUuid(commentPgId, 'commentId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      UPDATE discussion_comments
      SET body = $2
      WHERE id = $1::uuid
        AND deleted_at IS NULL
        AND moderation_status = 'ACTIVE'::content_moderation_status
    `,
    [commentPgId, String(body).trim()]
  );

  if (result.rowCount === 0) {
    return null;
  }

  return findCommentWithContextById(commentPgId, { executor: db });
}

export async function softDeleteCommentById(commentPgId, deletedByPgId, { executor } = {}) {
  assertUuid(commentPgId, 'commentId');
  assertUuid(deletedByPgId, 'deletedByPgId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      SELECT id, post_id AS "postId", deleted_at AS "deletedAt"
      FROM soft_delete_discussion_comment_thread($1::uuid, $2::uuid)
      WHERE id = $1::uuid
      LIMIT 1
    `,
    [commentPgId, deletedByPgId]
  );
  return result.rows[0] ?? null;
}

export const socialCommentRepository = {
  lockCommentByIdForShare,
  lockCommentByIdForUpdate,
  findCommentWithContextById,
  createComment,
  listTopLevelCommentsByPost,
  listRepliesByParentIds,
  updateCommentBodyById,
  softDeleteCommentById,
};
