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
