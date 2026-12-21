import { badRequest, conflict, forbidden, notFound } from '../../utils/ApiError.js';
import { withPgTransaction } from '../../utils/postgresTransaction.js';
import {
  decodeChronologicalCursor,
  encodeChronologicalCursor,
} from '../../utils/socialCursor.js';
import { subjectRepository } from '../subjects/subject.repository.js';
import { DISCUSSION_SCOPES } from './socialDiscussion.constants.js';
import { toCommentResponse } from './socialDiscussion.mapper.js';
import { socialDiscussionRepository } from './socialDiscussion.repository.js';
import { assertSubjectDiscussionAccess } from './socialDiscussionAuth.service.js';
import { socialCommentRepository } from './socialComment.repository.js';

function assertWritableSubjectState(scope, isArchived) {
  if (scope === DISCUSSION_SCOPES.SUBJECT && isArchived) {
    throw conflict('This subject is archived and discussions are read-only');
  }
}

export async function listPostComments({ postId, viewerPgId, limit = 20, cursor }) {
  const decodedCursor = decodeChronologicalCursor(cursor);
  const post = await socialDiscussionRepository.findPostWithSubjectById(postId);
  if (!post) {
    throw notFound('Post not found');
  }

  if (post.scope === DISCUSSION_SCOPES.SUBJECT) {
    await assertSubjectDiscussionAccess({
      studentPgId: viewerPgId,
      subjectPgId: post.subjectId,
      subject: {
        id: post.subjectId,
        isArchived: post.subjectIsArchived,
      },
      requireWritable: false,
    });
  }

  if (post.deletedAt !== null || (post.moderationStatus && post.moderationStatus !== 'ACTIVE')) {
    throw notFound('Post not found');
  }

  const topRows = await socialCommentRepository.listTopLevelCommentsByPost({
    postPgId: post.id,
    limit,
    cursor: decodedCursor,
  });

  const hasNextPage = topRows.length > limit;
  const pageRows = hasNextPage ? topRows.slice(0, limit) : topRows;
  const last = pageRows.at(-1);

  const replyRows = await socialCommentRepository.listRepliesByParentIds(
    pageRows.map((row) => row.id)
  );
  const repliesByParentId = new Map();
  for (const reply of replyRows) {
    const bucket = repliesByParentId.get(reply.parentCommentId) || [];
    bucket.push(toCommentResponse(reply, viewerPgId));
    repliesByParentId.set(reply.parentCommentId, bucket);
  }

  return {
    items: pageRows
      .map((row) => toCommentResponse(row, viewerPgId, repliesByParentId.get(row.id) || []))
      .filter(Boolean),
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

export async function createPostComment({
  postId,
  parentCommentId = null,
  viewerPgId,
  body,
}) {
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
    assertWritableSubjectState(post.scope, isArchived);

    if (parentCommentId) {
      await socialCommentRepository.lockCommentByIdForShare(parentCommentId, { executor: client });
      const parent = await socialCommentRepository.findCommentWithContextById(parentCommentId, {
        executor: client,
      });
      if (!parent || parent.postId !== post.id) {
        throw badRequest('Parent comment does not belong to this post');
      }
      if (
        (parent.moderationStatus && parent.moderationStatus !== 'ACTIVE') ||
        parent.parentDeletedAt !== null ||
        (parent.parentModerationStatus && parent.parentModerationStatus !== 'ACTIVE')
      ) {
        throw notFound('Comment not found');
      }
      if (parent.parentCommentId !== null) {
        throw badRequest('Nested replies deeper than one level are not permitted');
      }
      if (parent.deletedAt !== null) {
        throw badRequest('Cannot reply to a deleted comment');
      }
    }

    const created = await socialCommentRepository.createComment(
      {
        postPgId: post.id,
        parentCommentPgId: parentCommentId,
        authorPgId: viewerPgId,
        body,
      },
      { executor: client }
    );

    return toCommentResponse(created, viewerPgId, []);
  });
}

export async function createCommentReply({ commentId, viewerPgId, body }) {
  return withPgTransaction(async (client) => {
    const initialParent = await socialCommentRepository.findCommentWithContextById(commentId, {
      executor: client,
    });
    if (!initialParent) {
      throw notFound('Comment not found');
    }

    let lockedSubject = null;
    if (
      initialParent.postScope === DISCUSSION_SCOPES.SUBJECT &&
      initialParent.postSubjectId
    ) {
      lockedSubject = await subjectRepository.findByIdForShare(initialParent.postSubjectId, {
        executor: client,
      });
    }

    await socialDiscussionRepository.lockPostByIdForShare(initialParent.postId, {
      executor: client,
    });
    await socialCommentRepository.lockCommentByIdForShare(commentId, { executor: client });

    const parent = await socialCommentRepository.findCommentWithContextById(commentId, {
      executor: client,
    });
    if (!parent) {
      throw notFound('Comment not found');
    }

    if (parent.postScope === DISCUSSION_SCOPES.SUBJECT) {
      await assertSubjectDiscussionAccess({
        studentPgId: viewerPgId,
        subjectPgId: parent.postSubjectId,
        subject: lockedSubject ?? {
          id: parent.postSubjectId,
          isArchived: parent.subjectIsArchived,
        },
        requireWritable: false,
        executor: client,
      });
    }

    if (
      parent.postDeletedAt !== null ||
      (parent.postModerationStatus && parent.postModerationStatus !== 'ACTIVE')
    ) {
      throw notFound('Post not found');
    }

    const isArchived = lockedSubject ? lockedSubject.isArchived : parent.subjectIsArchived;
    assertWritableSubjectState(parent.postScope, isArchived);

    if (
      (parent.moderationStatus && parent.moderationStatus !== 'ACTIVE') ||
      parent.parentDeletedAt !== null ||
      (parent.parentModerationStatus && parent.parentModerationStatus !== 'ACTIVE')
    ) {
      throw notFound('Comment not found');
    }

    if (parent.parentCommentId !== null) {
      throw badRequest('Nested replies deeper than one level are not permitted');
    }

    if (parent.deletedAt !== null) {
      throw badRequest('Cannot reply to a deleted comment');
    }

    const created = await socialCommentRepository.createComment(
      {
        postPgId: parent.postId,
        parentCommentPgId: parent.id,
        authorPgId: viewerPgId,
        body,
      },
      { executor: client }
    );

    return toCommentResponse(created, viewerPgId);
  });
}

async function resolveAuthorizedMutableComment({ commentId, viewerPgId, executor }) {
  const initialComment = await socialCommentRepository.findCommentWithContextById(commentId, {
    executor,
  });
  if (!initialComment) {
    throw notFound('Comment not found');
  }

  let lockedSubject = null;
  if (
    initialComment.postScope === DISCUSSION_SCOPES.SUBJECT &&
    initialComment.postSubjectId
  ) {
    lockedSubject = await subjectRepository.findByIdForShare(initialComment.postSubjectId, {
      executor,
    });
  }

  await socialDiscussionRepository.lockPostByIdForShare(initialComment.postId, { executor });
  const lockedCommentId = await socialCommentRepository.lockCommentByIdForUpdate(commentId, {
    executor,
  });
  if (!lockedCommentId) {
    throw notFound('Comment not found');
  }

  const comment = await socialCommentRepository.findCommentWithContextById(commentId, {
    executor,
  });
  if (!comment) {
    throw notFound('Comment not found');
  }

  if (comment.postScope === DISCUSSION_SCOPES.SUBJECT) {
    await assertSubjectDiscussionAccess({
      studentPgId: viewerPgId,
      subjectPgId: comment.postSubjectId,
      subject: lockedSubject ?? {
        id: comment.postSubjectId,
        isArchived: comment.subjectIsArchived,
      },
      requireWritable: false,
      executor,
    });
  }

  if (
    comment.postDeletedAt !== null ||
    (comment.postModerationStatus && comment.postModerationStatus !== 'ACTIVE')
  ) {
    throw notFound('Post not found');
  }

  if (
    comment.deletedAt !== null ||
    (comment.moderationStatus && comment.moderationStatus !== 'ACTIVE') ||
    comment.parentDeletedAt !== null ||
    (comment.parentModerationStatus && comment.parentModerationStatus !== 'ACTIVE')
  ) {
    throw notFound('Comment not found');
  }

  const isArchived = lockedSubject ? lockedSubject.isArchived : comment.subjectIsArchived;
  assertWritableSubjectState(comment.postScope, isArchived);

  if (comment.authorId !== viewerPgId) {
    throw forbidden('You can only modify your own content');
  }

  return comment;
}

export async function updateDiscussionComment({ commentId, viewerPgId, body }) {
  return withPgTransaction(async (client) => {
    await resolveAuthorizedMutableComment({ commentId, viewerPgId, executor: client });
    const updated = await socialCommentRepository.updateCommentBodyById(commentId, body, {
      executor: client,
    });
    if (!updated) {
      throw notFound('Comment not found');
    }
    return toCommentResponse(updated, viewerPgId);
  });
}

export async function softDeleteDiscussionComment({ commentId, viewerPgId }) {
  return withPgTransaction(async (client) => {
    await resolveAuthorizedMutableComment({ commentId, viewerPgId, executor: client });
    const deleted = await socialCommentRepository.softDeleteCommentById(commentId, viewerPgId, {
      executor: client,
    });
    if (!deleted) {
      throw notFound('Comment not found');
    }
    return {
      id: deleted.id,
      postId: deleted.postId,
      deleted: true,
      deletedAt: deleted.deletedAt,
    };
  });
}
