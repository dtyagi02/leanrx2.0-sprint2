import { REPORT_TARGET_TYPES } from './socialModeration.constants.js';

function buildPreview(text = '') {
  const clean = String(text ?? '').trim();
  if (clean.length <= 180) return clean;
  return `${clean.slice(0, 177)}...`;
}

export function toSubmittedReportResponse(row) {
  if (!row) return null;
  return {
    id: row.id,
    targetType: row.targetType,
    targetId: row.targetType === REPORT_TARGET_TYPES.POST ? row.postId : row.commentId,
    reason: row.reason,
    status: row.status,
    createdAt: row.createdAt,
  };
}

export function toModerationQueueItem(row) {
  if (!row) return null;
  const targetId = row.targetType === REPORT_TARGET_TYPES.POST ? row.postId : row.commentId;
  const rawPreview =
    row.targetType === REPORT_TARGET_TYPES.POST
      ? row.postTitle
        ? `${row.postTitle} — ${row.postBody}`
        : row.postBody
      : row.commentBody;

  return {
    id: row.id,
    targetType: row.targetType,
    targetId,
    reason: row.reason,
    details: row.details ?? '',
    status: row.status,
    reporter: row.reporterId
      ? {
          id: row.reporterLegacyMongoId || row.reporterId,
          username: row.reporterUsername,
          name: row.reporterName ?? '',
        }
      : null,
    targetAuthor: row.targetAuthorId
      ? {
          id: row.targetAuthorLegacyMongoId || row.targetAuthorId,
          username: row.targetAuthorUsername,
          name: row.targetAuthorName ?? '',
        }
      : null,
    subject: row.subjectId
      ? {
          id: row.subjectLegacyMongoId || row.subjectId,
          name: row.subjectName,
          isArchived: Boolean(row.subjectIsArchived),
        }
      : null,
    targetPreview: buildPreview(rawPreview),
    targetModerationStatus: row.targetModerationStatus,
    targetDeletedAt: row.targetDeletedAt ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function toModerationAuditItem(row) {
  if (!row) return null;
  return {
    id: row.id,
    moderatorExternalId: row.moderatorExternalId ?? null,
    moderatorUsernameSnapshot: row.moderatorUsernameSnapshot ?? '',
    action: row.action,
    targetType: row.targetType,
    postExternalId: row.postExternalId ?? null,
    commentExternalId: row.commentExternalId ?? null,
    reportExternalId: row.reportExternalId ?? null,
    targetExternalId: row.targetExternalId,
    targetAuthorExternalId: row.targetAuthorExternalId ?? null,
    targetAuthorUsernameSnapshot: row.targetAuthorUsernameSnapshot ?? '',
    targetSubjectExternalId: row.targetSubjectExternalId ?? null,
    targetSubjectNameSnapshot: row.targetSubjectNameSnapshot ?? '',
    targetTitleSnapshot: row.targetTitleSnapshot ?? null,
    targetBodySnapshot: row.targetBodySnapshot ?? '',
    reportReasonSnapshot: row.reportReasonSnapshot ?? null,
    reportDetailsSnapshot: row.reportDetailsSnapshot ?? null,
    reason: row.reason ?? '',
    previousState: row.previousState,
    newState: row.newState,
    createdAt: row.createdAt,
  };
}

export function toModerationReportDetail(row, auditHistory = []) {
  if (!row) return null;
  const targetId = row.targetType === REPORT_TARGET_TYPES.POST ? row.postId : row.commentId;
  return {
    id: row.id,
    targetType: row.targetType,
    targetId,
    reason: row.reason,
    details: row.details ?? '',
    status: row.status,
    resolutionNote: row.resolutionNote ?? '',
    reviewedBy: row.reviewerId
      ? {
          id: row.reviewerLegacyMongoId || row.reviewerId,
          username: row.reviewerUsername,
          name: row.reviewerName ?? '',
        }
      : null,
    reviewedAt: row.reviewedAt ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    reporter: row.reporterId
      ? {
          id: row.reporterLegacyMongoId || row.reporterId,
          username: row.reporterUsername,
          name: row.reporterName ?? '',
        }
      : null,
    target: {
      id: targetId,
      type: row.targetType,
      title: row.targetType === REPORT_TARGET_TYPES.POST ? row.postTitle : null,
      body: row.targetType === REPORT_TARGET_TYPES.POST ? row.postBody : row.commentBody,
      scope: row.targetScope,
      moderationStatus: row.targetModerationStatus,
      moderatedAt: row.targetModeratedAt ?? null,
      moderationReason: row.targetModerationReason ?? '',
      deletedAt: row.targetDeletedAt ?? null,
      parentCommentId: row.targetType === REPORT_TARGET_TYPES.COMMENT ? row.commentParentId ?? null : null,
      parentPostId: row.effectivePostId,
      parentPostTitle: row.postTitle ?? row.parentPostTitle ?? null,
      author: row.targetAuthorId
        ? {
            id: row.targetAuthorLegacyMongoId || row.targetAuthorId,
            username: row.targetAuthorUsername,
            name: row.targetAuthorName ?? '',
          }
        : null,
      subject: row.subjectId
        ? {
            id: row.subjectLegacyMongoId || row.subjectId,
            name: row.subjectName,
            isArchived: Boolean(row.subjectIsArchived),
          }
        : null,
    },
    auditHistory: auditHistory.map(toModerationAuditItem),
  };
}
