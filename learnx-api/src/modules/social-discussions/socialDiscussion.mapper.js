import { DISCUSSION_SCOPES } from './socialDiscussion.constants.js';

/**
 * Formats a joined discussion_posts row into the public API PostItem contract.
 */
export function toPostResponse(row, viewerPgId = null) {
  if (!row) return null;

  const isSubject = row.scope === DISCUSSION_SCOPES.SUBJECT;
  const externalSubjectId = isSubject ? row.subjectLegacyMongoId || row.subjectId || null : null;

  return {
    id: row.id,
    scope: row.scope,
    subjectId: externalSubjectId,
    subject:
      isSubject && row.subjectId
        ? {
            id: externalSubjectId,
            name: row.subjectName,
            difficulty: row.subjectDifficulty ?? null,
            isArchived: Boolean(row.subjectIsArchived),
          }
        : null,
    author: row.authorId
      ? {
          id: row.authorLegacyMongoId || row.authorId,
          username: row.authorUsername,
          name: row.authorName ?? '',
        }
      : null,
    title: row.title,
    body: row.body,
    likesCount: Number(row.likesCount ?? 0),
    commentsCount: Number(row.commentsCount ?? 0),
    likedByMe: Boolean(row.likedByMe ?? false),
    isAuthor: Boolean(viewerPgId && row.authorId === viewerPgId),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * Formats a discussion_comments row into the public CommentItem contract.
 * Deleted, hidden, or removed comments (and their threads) are never exposed.
 */
export function toCommentResponse(row, viewerPgId = null, replies = []) {
  if (!row) return null;
  if (row.deletedAt !== null || (row.moderationStatus && row.moderationStatus !== 'ACTIVE')) {
    return null;
  }

  const isTopLevel = row.parentCommentId === null || row.parentCommentId === undefined;
  return {
    id: row.id,
    postId: row.postId,
    parentCommentId: row.parentCommentId ?? null,
    author: row.authorId
      ? {
          id: row.authorLegacyMongoId || row.authorId,
          username: row.authorUsername,
          name: row.authorName ?? '',
        }
      : null,
    body: row.body,
    isDeleted: false,
    isAuthor: Boolean(viewerPgId && row.authorId === viewerPgId),
    canReply: isTopLevel,
    ...(isTopLevel ? { replies: replies.filter(Boolean) } : {}),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
