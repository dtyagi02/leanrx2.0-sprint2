import { badRequest, conflict, notFound } from '../../utils/ApiError.js';
import { withPgTransaction } from '../../utils/postgresTransaction.js';
import {
  decodeChronologicalCursor,
  encodeChronologicalCursor,
} from '../../utils/socialCursor.js';
import { socialCommentRepository } from '../social-discussions/socialComment.repository.js';
import { DISCUSSION_SCOPES } from '../social-discussions/socialDiscussion.constants.js';
import { socialDiscussionRepository } from '../social-discussions/socialDiscussion.repository.js';
import { assertSubjectDiscussionAccess } from '../social-discussions/socialDiscussionAuth.service.js';
import { subjectRepository } from '../subjects/subject.repository.js';
import {
  CLOSED_REPORT_STATUSES,
  CONTENT_ACTIONS,
  MODERATION_ACTIONS,
  MODERATION_STATUSES,
  REPORT_STATUSES,
  REPORT_TARGET_TYPES,
} from './socialModeration.constants.js';
import {
  toModerationAuditItem,
  toModerationQueueItem,
  toModerationReportDetail,
  toSubmittedReportResponse,
} from './socialModeration.mapper.js';
import { socialModerationRepository } from './socialModeration.repository.js';

function resolveNextModerationState(currentStatus, contentAction, expectedModerationStatus) {
  if (expectedModerationStatus && currentStatus !== expectedModerationStatus) {
    throw conflict(
      `Content moderation state has changed (expected ${expectedModerationStatus}, current ${currentStatus})`
    );
  }

  if (currentStatus === MODERATION_STATUSES.REMOVED) {
    if (contentAction === CONTENT_ACTIONS.RESTORE_CONTENT) {
      throw conflict('Permanently removed content cannot be restored');
    }
    throw conflict('Content is already permanently removed');
  }

  if (contentAction === CONTENT_ACTIONS.HIDE_CONTENT) {
    if (currentStatus !== MODERATION_STATUSES.ACTIVE) {
      throw conflict('Only ACTIVE content can be hidden');
    }
    return MODERATION_STATUSES.HIDDEN;
  }

  if (contentAction === CONTENT_ACTIONS.RESTORE_CONTENT) {
    if (currentStatus !== MODERATION_STATUSES.HIDDEN) {
      throw conflict('Only HIDDEN content can be restored');
    }
    return MODERATION_STATUSES.ACTIVE;
  }

  if (contentAction === CONTENT_ACTIONS.REMOVE_CONTENT) {
    return MODERATION_STATUSES.REMOVED;
  }

  throw badRequest(`Unsupported moderation action: ${contentAction}`);
}

/**
 * Student report creation with deterministic evaluation order:
 * 1. Target lookup (locked FOR SHARE) -> 404 if missing
 * 2. SUBJECT scope enrollment check -> 403 before visibility/delete leaks
 * 3. Active content check (deletedAt NULL & moderationStatus ACTIVE) -> 404
 * 4. Self-report rejection -> 400
 * 5. Duplicate open report rejection -> 409 via DB partial unique index
 */
export async function submitStudentReport({ viewerPgId, targetType, targetId, reason, details }) {
  return withPgTransaction(async (client) => {
    if (targetType === REPORT_TARGET_TYPES.POST) {
      const initialPost = await socialDiscussionRepository.findPostWithSubjectById(targetId, {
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

      const lockedPostId = await socialDiscussionRepository.lockPostByIdForShare(targetId, {
        executor: client,
      });
      if (!lockedPostId) {
        throw notFound('Post not found');
      }

      const post = await socialDiscussionRepository.findPostWithSubjectById(targetId, {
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

      if (post.deletedAt !== null || post.moderationStatus !== MODERATION_STATUSES.ACTIVE) {
        throw notFound('Post not found');
      }

      if (post.authorId && post.authorId === viewerPgId) {
        throw badRequest('You cannot report your own content');
      }

      const created = await socialModerationRepository.createContentReport(
        {
          targetType: REPORT_TARGET_TYPES.POST,
          postPgId: post.id,
          reporterPgId: viewerPgId,
          reason,
          details,
        },
        { executor: client }
      );
      return toSubmittedReportResponse(created);
    }

    const initialComment = await socialCommentRepository.findCommentWithContextById(targetId, {
      executor: client,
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
        executor: client,
      });
    }

    await socialDiscussionRepository.lockPostByIdForShare(initialComment.postId, {
      executor: client,
    });
    const lockedCommentId = await socialCommentRepository.lockCommentByIdForShare(targetId, {
      executor: client,
    });
    if (!lockedCommentId) {
      throw notFound('Comment not found');
    }

    const comment = await socialCommentRepository.findCommentWithContextById(targetId, {
      executor: client,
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
        executor: client,
      });
    }

    if (
      comment.postDeletedAt !== null ||
      comment.postModerationStatus !== MODERATION_STATUSES.ACTIVE
    ) {
      throw notFound('Post not found');
    }

    if (
      comment.deletedAt !== null ||
      comment.moderationStatus !== MODERATION_STATUSES.ACTIVE ||
      comment.parentDeletedAt !== null ||
      (comment.parentModerationStatus &&
        comment.parentModerationStatus !== MODERATION_STATUSES.ACTIVE)
    ) {
      throw notFound('Comment not found');
    }

    if (comment.authorId && comment.authorId === viewerPgId) {
      throw badRequest('You cannot report your own content');
    }

    const created = await socialModerationRepository.createContentReport(
      {
        targetType: REPORT_TARGET_TYPES.COMMENT,
        commentPgId: comment.id,
        reporterPgId: viewerPgId,
        reason,
        details,
      },
      { executor: client }
    );
    return toSubmittedReportResponse(created);
  });
}

export async function getModerationReportsQueue({
  status,
  targetType,
  reason,
  from,
  to,
  limit = 20,
  cursor,
}) {
  const decodedCursor = decodeChronologicalCursor(cursor);
  const { rows, countsByStatus } = await socialModerationRepository.listModerationReports({
    status,
    targetType,
    reason,
    from,
    to,
    limit,
    cursor: decodedCursor,
  });

  const hasNextPage = rows.length > limit;
  const pageRows = hasNextPage ? rows.slice(0, limit) : rows;
  const last = pageRows.at(-1);

  return {
    items: pageRows.map(toModerationQueueItem),
    countsByStatus,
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

export async function getModerationReportDetail(reportId) {
  const report = await socialModerationRepository.findReportDetailById(reportId);
  if (!report) {
    throw notFound('Report not found');
  }

  const targetId =
    report.targetType === REPORT_TARGET_TYPES.POST ? report.postId : report.commentId;
  const auditHistory = await socialModerationRepository.listAuditLogsForTarget({
    targetType: report.targetType,
    targetExternalId: targetId,
    reportExternalId: report.id,
  });

  return toModerationReportDetail(report, auditHistory);
}

/**
 * Transitions a report atomically (and optionally performs a target content action)
 * in global lock order: subjects -> discussion_posts -> discussion_comments -> content_reports.
 */
export async function reviewModerationReport({
  reportId,
  moderatorUser,
  status,
  contentAction = CONTENT_ACTIONS.NONE,
  resolutionNote = '',
  expectedReportStatus,
  expectedModerationStatus,
}) {
  return withPgTransaction(async (client) => {
    const lockIds = await socialModerationRepository.findReportLockIds(reportId, {
      executor: client,
    });
    if (!lockIds) {
      throw notFound('Report not found');
    }

    if (lockIds.subjectId) {
      await subjectRepository.findByIdForShare(lockIds.subjectId, { executor: client });
    }
    if (lockIds.effectivePostId) {
      await socialDiscussionRepository.lockPostByIdForUpdate(lockIds.effectivePostId, {
        executor: client,
      });
    }
    if (lockIds.commentId) {
      await socialCommentRepository.lockCommentByIdForUpdate(lockIds.commentId, {
        executor: client,
      });
      if (contentAction === CONTENT_ACTIONS.REMOVE_CONTENT) {
        await socialModerationRepository.lockChildCommentsForUpdate(lockIds.commentId, {
          executor: client,
        });
      }
    }

    const lockedReportId = await socialModerationRepository.lockReportByIdForUpdate(reportId, {
      executor: client,
    });
    if (!lockedReportId) {
      throw notFound('Report not found');
    }

    const report = await socialModerationRepository.findReportDetailById(reportId, {
      executor: client,
    });
    if (!report) {
      throw notFound('Report not found');
    }

    if (expectedReportStatus && report.status !== expectedReportStatus) {
      throw conflict(
        `Report status has changed (expected ${expectedReportStatus}, current ${report.status})`
      );
    }

    if (CLOSED_REPORT_STATUSES.includes(report.status)) {
      throw conflict('Report is already closed');
    }

    if (
      status === REPORT_STATUSES.UNDER_REVIEW &&
      report.status === REPORT_STATUSES.UNDER_REVIEW
    ) {
      throw conflict('Report is already under review');
    }

    const isClosing = CLOSED_REPORT_STATUSES.includes(status);
    const now = new Date();
    let targetModerationStatus = report.targetModerationStatus;
    let auditAction;
    let previousState = report.status;
    let newState = status;

    if (status === REPORT_STATUSES.UNDER_REVIEW) {
      auditAction = MODERATION_ACTIONS.MARK_UNDER_REVIEW;
    } else if (status === REPORT_STATUSES.DISMISSED) {
      auditAction = MODERATION_ACTIONS.DISMISS_REPORT;
    } else {
      const nextModStatus = resolveNextModerationState(
        report.targetModerationStatus,
        contentAction,
        expectedModerationStatus
      );
      previousState = report.targetModerationStatus;
      newState = nextModStatus;
      targetModerationStatus = nextModStatus;
      auditAction = contentAction;

      const modUpdatePayload =
        nextModStatus === MODERATION_STATUSES.ACTIVE
          ? {
              moderationStatus: MODERATION_STATUSES.ACTIVE,
              moderatedByPgId: null,
              moderatedAt: null,
              moderationReason: '',
            }
          : {
              moderationStatus: nextModStatus,
              moderatedByPgId: moderatorUser.pgId,
              moderatedAt: now,
              moderationReason: resolutionNote.trim().slice(0, 500),
            };

      if (report.targetType === REPORT_TARGET_TYPES.POST) {
        await socialModerationRepository.updatePostModerationStatus(
          report.postId,
          modUpdatePayload,
          { executor: client }
        );
      } else {
        await socialModerationRepository.updateCommentModerationStatus(
          report.commentId,
          modUpdatePayload,
          { executor: client }
        );
      }
    }

    const updatedReport = await socialModerationRepository.updateReportStatusById(
      report.id,
      {
        status,
        reviewedByPgId: moderatorUser.pgId,
        reviewedAt: isClosing ? now : null,
        resolutionNote: isClosing ? resolutionNote : '',
      },
      { executor: client }
    );

    const targetId =
      report.targetType === REPORT_TARGET_TYPES.POST ? report.postId : report.commentId;

    await socialModerationRepository.insertAuditLog(
      {
        moderatorExternalId: moderatorUser.pgId,
        moderatorUsernameSnapshot: moderatorUser.username,
        action: auditAction,
        targetType: report.targetType,
        postExternalId: report.effectivePostId,
        commentExternalId:
          report.targetType === REPORT_TARGET_TYPES.COMMENT ? report.commentId : null,
        reportExternalId: report.id,
        targetExternalId: targetId,
        targetAuthorExternalId: report.targetAuthorId ?? null,
        targetAuthorUsernameSnapshot: report.targetAuthorUsername ?? '',
        targetSubjectExternalId: report.subjectId ?? null,
        targetSubjectNameSnapshot: report.subjectName ?? '',
        targetTitleSnapshot:
          report.targetType === REPORT_TARGET_TYPES.POST ? report.postTitle : null,
        targetBodySnapshot:
          report.targetType === REPORT_TARGET_TYPES.POST
            ? report.postBody
            : report.commentBody,
        reportReasonSnapshot: report.reason,
        reportDetailsSnapshot: report.details ?? '',
        reason: resolutionNote,
        previousState,
        newState,
      },
      { executor: client }
    );

    return {
      report: updatedReport,
      targetModerationStatus,
    };
  });
}

/**
 * Direct content moderation for a discussion post or comment (does NOT resolve reports).
 */
export async function moderatePost({ postId, moderatorUser, action, reason, expectedModerationStatus }) {
  return withPgTransaction(async (client) => {
    const initial = await socialModerationRepository.findPostForModeration(postId, {
      executor: client,
    });
    if (!initial) {
      throw notFound('Post not found');
    }

    if (initial.subjectId) {
      await subjectRepository.findByIdForShare(initial.subjectId, { executor: client });
    }
    const lockedId = await socialDiscussionRepository.lockPostByIdForUpdate(postId, {
      executor: client,
    });
    if (!lockedId) {
      throw notFound('Post not found');
    }

    const post = await socialModerationRepository.findPostForModeration(postId, {
      executor: client,
    });
    if (!post) {
      throw notFound('Post not found');
    }

    const nextStatus = resolveNextModerationState(
      post.moderationStatus,
      action,
      expectedModerationStatus
    );
    const now = new Date();
    const updated = await socialModerationRepository.updatePostModerationStatus(
      post.id,
      nextStatus === MODERATION_STATUSES.ACTIVE
        ? {
            moderationStatus: MODERATION_STATUSES.ACTIVE,
            moderatedByPgId: null,
            moderatedAt: null,
            moderationReason: '',
          }
        : {
            moderationStatus: nextStatus,
            moderatedByPgId: moderatorUser.pgId,
            moderatedAt: now,
            moderationReason: reason,
          },
      { executor: client }
    );

    await socialModerationRepository.insertAuditLog(
      {
        moderatorExternalId: moderatorUser.pgId,
        moderatorUsernameSnapshot: moderatorUser.username,
        action,
        targetType: REPORT_TARGET_TYPES.POST,
        postExternalId: post.id,
        commentExternalId: null,
        reportExternalId: null,
        targetExternalId: post.id,
        targetAuthorExternalId: post.authorId ?? null,
        targetAuthorUsernameSnapshot: post.authorUsername ?? '',
        targetSubjectExternalId: post.subjectId ?? null,
        targetSubjectNameSnapshot: post.subjectName ?? '',
        targetTitleSnapshot: post.title,
        targetBodySnapshot: post.body,
        reason,
        previousState: post.moderationStatus,
        newState: nextStatus,
      },
      { executor: client }
    );

    return {
      targetType: REPORT_TARGET_TYPES.POST,
      targetId: updated.id,
      moderationStatus: updated.moderationStatus,
      moderatedAt: updated.moderatedAt,
      moderationReason: updated.moderationReason,
    };
  });
}

export async function moderateComment({
  commentId,
  moderatorUser,
  action,
  reason,
  expectedModerationStatus,
}) {
  return withPgTransaction(async (client) => {
    const initial = await socialModerationRepository.findCommentForModeration(commentId, {
      executor: client,
    });
    if (!initial) {
      throw notFound('Comment not found');
    }

    if (initial.subjectId) {
      await subjectRepository.findByIdForShare(initial.subjectId, { executor: client });
    }
    await socialDiscussionRepository.lockPostByIdForUpdate(initial.postId, { executor: client });
    const lockedId = await socialCommentRepository.lockCommentByIdForUpdate(commentId, {
      executor: client,
    });
    if (!lockedId) {
      throw notFound('Comment not found');
    }
    if (action === CONTENT_ACTIONS.REMOVE_CONTENT && initial.parentCommentId === null) {
      await socialModerationRepository.lockChildCommentsForUpdate(commentId, { executor: client });
    }

    const comment = await socialModerationRepository.findCommentForModeration(commentId, {
      executor: client,
    });
    if (!comment) {
      throw notFound('Comment not found');
    }

    const nextStatus = resolveNextModerationState(
      comment.moderationStatus,
      action,
      expectedModerationStatus
    );
    const now = new Date();
    const updated = await socialModerationRepository.updateCommentModerationStatus(
      comment.id,
      nextStatus === MODERATION_STATUSES.ACTIVE
        ? {
            moderationStatus: MODERATION_STATUSES.ACTIVE,
            moderatedByPgId: null,
            moderatedAt: null,
            moderationReason: '',
          }
        : {
            moderationStatus: nextStatus,
            moderatedByPgId: moderatorUser.pgId,
            moderatedAt: now,
            moderationReason: reason,
          },
      { executor: client }
    );

    await socialModerationRepository.insertAuditLog(
      {
        moderatorExternalId: moderatorUser.pgId,
        moderatorUsernameSnapshot: moderatorUser.username,
        action,
        targetType: REPORT_TARGET_TYPES.COMMENT,
        postExternalId: comment.postId,
        commentExternalId: comment.id,
        reportExternalId: null,
        targetExternalId: comment.id,
        targetAuthorExternalId: comment.authorId ?? null,
        targetAuthorUsernameSnapshot: comment.authorUsername ?? '',
        targetSubjectExternalId: comment.subjectId ?? null,
        targetSubjectNameSnapshot: comment.subjectName ?? '',
        targetTitleSnapshot: null,
        targetBodySnapshot: comment.body,
        reason,
        previousState: comment.moderationStatus,
        newState: nextStatus,
      },
      { executor: client }
    );

    return {
      targetType: REPORT_TARGET_TYPES.COMMENT,
      targetId: updated.id,
      moderationStatus: updated.moderationStatus,
      moderatedAt: updated.moderatedAt,
      moderationReason: updated.moderationReason,
    };
  });
}

export async function getModerationAuditLogs({ targetType, action, from, to, limit = 20, cursor }) {
  const decodedCursor = decodeChronologicalCursor(cursor);
  const rows = await socialModerationRepository.listAuditLogs({
    targetType,
    action,
    from,
    to,
    limit,
    cursor: decodedCursor,
  });

  const hasNextPage = rows.length > limit;
  const pageRows = hasNextPage ? rows.slice(0, limit) : rows;
  const last = pageRows.at(-1);

  return {
    items: pageRows.map(toModerationAuditItem),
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
