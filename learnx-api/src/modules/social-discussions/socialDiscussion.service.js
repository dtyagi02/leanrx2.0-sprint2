import { conflict, forbidden, notFound } from '../../utils/ApiError.js';
import { withPgTransaction } from '../../utils/postgresTransaction.js';
import {
  decodeChronologicalCursor,
  encodeChronologicalCursor,
} from '../../utils/socialCursor.js';
import { socialProfileRepository } from '../social-profiles/socialProfile.repository.js';
import { subjectRepository } from '../subjects/subject.repository.js';
import { DISCUSSION_SCOPES } from './socialDiscussion.constants.js';
import { toPostResponse } from './socialDiscussion.mapper.js';
import { socialDiscussionRepository } from './socialDiscussion.repository.js';
import { assertSubjectDiscussionAccess } from './socialDiscussionAuth.service.js';

export async function createDiscussionPost({ viewerPgId, scope, subjectId, title, body }) {
  return withPgTransaction(async (client) => {
    let subjectPgId = null;

    if (scope === DISCUSSION_SCOPES.SUBJECT) {
      const subject = await subjectRepository.findByLegacyMongoIdForShare(subjectId, {
        executor: client,
      });
      if (!subject) {
        throw notFound(`Subject ${subjectId} not found`);
      }

      await assertSubjectDiscussionAccess({
        studentPgId: viewerPgId,
        subjectPgId: subject.id,
        subject,
        requireWritable: true,
        executor: client,
      });

      subjectPgId = subject.id;
    }

    const created = await socialDiscussionRepository.createPost(
      {
        authorPgId: viewerPgId,
        scope,
        subjectPgId,
        title,
        body,
      },
      { executor: client }
    );

    return toPostResponse(created, viewerPgId);
  });
}

export async function listDiscussionPosts({
  viewerPgId,
  feed = 'general',
  subjectId,
  authorId,
  q = '',
  limit = 20,
  cursor,
}) {
  const decodedCursor = decodeChronologicalCursor(cursor);
  let scope = DISCUSSION_SCOPES.GENERAL;
  let subjectPgId = null;
  let authorPgId = null;

  if (feed === 'subject') {
    scope = DISCUSSION_SCOPES.SUBJECT;
    const subject = await subjectRepository.findByLegacyMongoId(subjectId);
    if (!subject) {
      throw notFound(`Subject ${subjectId} not found`);
    }

    await assertSubjectDiscussionAccess({
      studentPgId: viewerPgId,
      subjectPgId: subject.id,
      subject,
      requireWritable: false,
    });

    subjectPgId = subject.id;
  } else if (feed === 'author') {
    const author = await socialProfileRepository.findActiveStudentProfileByExternalId(
      authorId,
      viewerPgId
    );
    if (!author) {
      throw notFound('Student not found');
    }
    authorPgId = author.id;
  }

  const rows = await socialDiscussionRepository.listPostsByFeed({
    feed,
    scope,
    subjectPgId,
    authorPgId,
    viewerPgId,
    q,
    limit,
    cursor: decodedCursor,
  });

  const hasNextPage = rows.length > limit;
  const pageRows = hasNextPage ? rows.slice(0, limit) : rows;
  const last = pageRows.at(-1);

  return {
    items: pageRows.map((row) => toPostResponse(row, viewerPgId)),
    nextCursor:
      hasNextPage && last
        ? encodeChronologicalCursor({
            createdAt: last.cursorCreatedAt || last.createdAt,
            id: last.id,
          })
        : null,
    hasNextPage,
  };
}

/**
 * Loads a post and applies the deterministic evaluation sequence.
 * When `mutating: true`, locks in strict deadlock-free order:
 * `subjects(id) FOR SHARE` (for SUBJECT posts) -> `discussion_posts(id) FOR UPDATE`,
 * then re-reads fresh committed post and subject archival state before evaluating:
 * 1. Post lookup -> 404
 * 2. If SUBJECT scoped, verify eligible enrollment -> 403 (before deleted check)
 * 3. Active post check (deleted_at IS NULL) -> 404
 * 4. If mutating, check archived subject -> 409
 * 5. If mutating, verify author ownership -> 403
 */
async function resolveAuthorizedPost({ postId, viewerPgId, mutating = false, executor }) {
  const initialPost = await socialDiscussionRepository.findPostWithSubjectById(postId, {
    executor,
    viewerPgId,
  });
  if (!initialPost) {
    throw notFound('Post not found');
  }

  let lockedSubject = null;
  let post = initialPost;

  if (mutating) {
    if (initialPost.scope === DISCUSSION_SCOPES.SUBJECT && initialPost.subjectId) {
      lockedSubject = await subjectRepository.findByIdForShare(initialPost.subjectId, {
        executor,
      });
    }
    const lockedPostId = await socialDiscussionRepository.lockPostByIdForUpdate(postId, {
      executor,
    });
    if (!lockedPostId) {
      throw notFound('Post not found');
    }
    post = await socialDiscussionRepository.findPostWithSubjectById(postId, {
      executor,
      viewerPgId,
    });
    if (!post) {
      throw notFound('Post not found');
    }
  }

  if (post.scope === DISCUSSION_SCOPES.SUBJECT) {
    await assertSubjectDiscussionAccess({
      studentPgId: viewerPgId,
      subjectPgId: post.subjectId,
      subject: lockedSubject ?? {
        id: post.subjectId,
        isArchived: post.subjectIsArchived,
      },
      requireWritable: false,
      executor,
    });
  }

  if (post.deletedAt !== null || (post.moderationStatus && post.moderationStatus !== 'ACTIVE')) {
    throw notFound('Post not found');
  }

  if (mutating) {
    const isArchived = lockedSubject ? lockedSubject.isArchived : post.subjectIsArchived;
    if (post.scope === DISCUSSION_SCOPES.SUBJECT && isArchived) {
      throw conflict('This subject is archived and discussions are read-only');
    }
    if (post.authorId !== viewerPgId) {
      throw forbidden('You can only modify your own content');
    }
  }

  return post;
}

export async function getDiscussionPostById({ postId, viewerPgId }) {
  const post = await resolveAuthorizedPost({ postId, viewerPgId, mutating: false });
  return toPostResponse(post, viewerPgId);
}

export async function updateDiscussionPost({ postId, viewerPgId, title, body }) {
  return withPgTransaction(async (client) => {
    await resolveAuthorizedPost({ postId, viewerPgId, mutating: true, executor: client });
    const updated = await socialDiscussionRepository.updatePostById(
      postId,
      { title, body },
      { executor: client, viewerPgId }
    );
    if (!updated) {
      throw notFound('Post not found');
    }
    return toPostResponse(updated, viewerPgId);
  });
}

export async function softDeleteDiscussionPost({ postId, viewerPgId }) {
  return withPgTransaction(async (client) => {
    await resolveAuthorizedPost({ postId, viewerPgId, mutating: true, executor: client });
    const deleted = await socialDiscussionRepository.softDeletePostById(postId, viewerPgId, {
      executor: client,
    });
    if (!deleted) {
      throw notFound('Post not found');
    }
    return {
      id: deleted.id,
      deleted: true,
      deletedAt: deleted.deletedAt,
    };
  });
}

async function togglePostLike({ postId, viewerPgId, shouldLike }) {
  return withPgTransaction(async (client) => {
    const initialPost = await socialDiscussionRepository.findPostWithSubjectById(postId, {
      executor: client,
    });
    if (!initialPost) {
      throw notFound('Post not found');
    }

    let lockedSubject = null;
    if (initialPost.scope === DISCUSSION_SCOPES.SUBJECT && initialPost.subjectId) {
      lockedSubject = await subjectRepository.findByIdForShare(initialPost.subjectId, {
        executor: client,
      });
    }

    const lockedPostId = await socialDiscussionRepository.lockPostByIdForShare(postId, {
      executor: client,
    });
    if (!lockedPostId) {
      throw notFound('Post not found');
    }

    const post = await socialDiscussionRepository.findPostWithSubjectById(postId, {
      executor: client,
      viewerPgId,
    });
    if (!post) {
      throw notFound('Post not found');
    }

    if (post.scope === DISCUSSION_SCOPES.SUBJECT) {
      await assertSubjectDiscussionAccess({
        studentPgId: viewerPgId,
        subjectPgId: post.subjectId,
        subject: lockedSubject ?? {
          id: post.subjectId,
          isArchived: post.subjectIsArchived,
        },
        requireWritable: false,
        executor: client,
      });
    }

    if (post.deletedAt !== null || (post.moderationStatus && post.moderationStatus !== 'ACTIVE')) {
      throw notFound('Post not found');
    }

    const isArchived = lockedSubject ? lockedSubject.isArchived : post.subjectIsArchived;
    if (post.scope === DISCUSSION_SCOPES.SUBJECT && isArchived) {
      throw conflict('This subject is archived and discussions are read-only');
    }

    const changed = shouldLike
      ? await socialDiscussionRepository.insertPostLike(post.id, viewerPgId, { executor: client })
      : await socialDiscussionRepository.deletePostLike(post.id, viewerPgId, { executor: client });

    const likesCount = await socialDiscussionRepository.countPostLikes(post.id, {
      executor: client,
    });

    return {
      postId: post.id,
      liked: Boolean(shouldLike),
      likesCount,
      changed,
    };
  });
}

export async function likeDiscussionPost({ postId, viewerPgId }) {
  return togglePostLike({ postId, viewerPgId, shouldLike: true });
}

export async function unlikeDiscussionPost({ postId, viewerPgId }) {
  return togglePostLike({ postId, viewerPgId, shouldLike: false });
}
