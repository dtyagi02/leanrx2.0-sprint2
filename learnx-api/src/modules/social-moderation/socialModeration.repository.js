import { resolvePgExecutor, translatePgConstraintError } from '../../utils/pgRepositoryUtils.js';
import { assertUuid } from '../../utils/uuid.js';
import { REPORT_STATUSES, REPORT_TARGET_TYPES } from './socialModeration.constants.js';

const AUDIT_LOG_SELECT = `
  mal.id,
  mal.moderator_external_id AS "moderatorExternalId",
  mal.moderator_username_snapshot AS "moderatorUsernameSnapshot",
  mal.action,
  mal.target_type AS "targetType",
  mal.post_external_id AS "postExternalId",
  mal.comment_external_id AS "commentExternalId",
  mal.report_external_id AS "reportExternalId",
  mal.target_external_id AS "targetExternalId",
  mal.target_author_external_id AS "targetAuthorExternalId",
  mal.target_author_username_snapshot AS "targetAuthorUsernameSnapshot",
  mal.target_subject_external_id AS "targetSubjectExternalId",
  mal.target_subject_name_snapshot AS "targetSubjectNameSnapshot",
  mal.target_title_snapshot AS "targetTitleSnapshot",
  mal.target_body_snapshot AS "targetBodySnapshot",
  mal.report_reason_snapshot AS "reportReasonSnapshot",
  mal.report_details_snapshot AS "reportDetailsSnapshot",
  mal.reason,
  mal.previous_state AS "previousState",
  mal.new_state AS "newState",
  mal.created_at AS "createdAt",
  to_char(mal.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "cursorCreatedAt"
`;

export async function createContentReport(
  { targetType, postPgId = null, commentPgId = null, reporterPgId, reason, details = '' },
  { executor } = {}
) {
  assertUuid(reporterPgId, 'reporterPgId');
  if (postPgId) assertUuid(postPgId, 'postId');
  if (commentPgId) assertUuid(commentPgId, 'commentId');
  const db = resolvePgExecutor(executor);

  try {
    const result = await db.query(
      `
        INSERT INTO content_reports (target_type, post_id, comment_id, reporter_id, reason, details)
        VALUES ($1::report_target_type, $2::uuid, $3::uuid, $4::uuid, $5::report_reason, $6)
        RETURNING
          id,
          target_type AS "targetType",
          post_id AS "postId",
          comment_id AS "commentId",
          reason,
          status,
          created_at AS "createdAt"
      `,
      [
        targetType,
        targetType === REPORT_TARGET_TYPES.POST ? postPgId : null,
        targetType === REPORT_TARGET_TYPES.COMMENT ? commentPgId : null,
        reporterPgId,
        reason,
        String(details ?? '').trim(),
      ]
    );
    return result.rows[0];
  } catch (err) {
    throw translatePgConstraintError(err, {
      uq_reports_open_post_reporter: 'You have already reported this content',
      uq_reports_open_comment_reporter: 'You have already reported this content',
    });
  }
}

export async function findReportLockIds(reportPgId, { executor } = {}) {
  assertUuid(reportPgId, 'reportId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      SELECT
        r.id,
        r.target_type AS "targetType",
        r.post_id AS "postId",
        r.comment_id AS "commentId",
        COALESCE(dp.id, cp.id) AS "effectivePostId",
        COALESCE(dp.subject_id, cp.subject_id) AS "subjectId"
      FROM content_reports r
      LEFT JOIN discussion_posts dp ON dp.id = r.post_id
      LEFT JOIN discussion_comments dc ON dc.id = r.comment_id
      LEFT JOIN discussion_posts cp ON cp.id = dc.post_id
      WHERE r.id = $1::uuid
      LIMIT 1
    `,
    [reportPgId]
  );
  return result.rows[0] ?? null;
}

export async function lockReportByIdForUpdate(reportPgId, { executor } = {}) {
  assertUuid(reportPgId, 'reportId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    'SELECT id FROM content_reports WHERE id = $1::uuid LIMIT 1 FOR UPDATE',
    [reportPgId]
  );
  return result.rows[0]?.id ?? null;
}

export async function findReportDetailById(reportPgId, { executor } = {}) {
  assertUuid(reportPgId, 'reportId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      SELECT
        r.id,
        r.target_type AS "targetType",
        r.post_id AS "postId",
        r.comment_id AS "commentId",
        r.reporter_id AS "reporterId",
        rep.legacy_mongo_id AS "reporterLegacyMongoId",
        rep.username AS "reporterUsername",
        rep.name AS "reporterName",
        r.reason,
        r.details,
        r.status,
        r.reviewed_by AS "reviewerId",
        rev.legacy_mongo_id AS "reviewerLegacyMongoId",
        rev.username AS "reviewerUsername",
        rev.name AS "reviewerName",
        r.reviewed_at AS "reviewedAt",
        r.resolution_note AS "resolutionNote",
        r.created_at AS "createdAt",
        r.updated_at AS "updatedAt",
        COALESCE(dp.id, cp.id) AS "effectivePostId",
        COALESCE(dp.scope, cp.scope) AS "targetScope",
        dp.title AS "postTitle",
        dp.body AS "postBody",
        cp.title AS "parentPostTitle",
        dc.body AS "commentBody",
        dc.parent_comment_id AS "commentParentId",
        COALESCE(dp.author_id, dc.author_id) AS "targetAuthorId",
        ta.legacy_mongo_id AS "targetAuthorLegacyMongoId",
        ta.username AS "targetAuthorUsername",
        ta.name AS "targetAuthorName",
        COALESCE(dp.moderation_status, dc.moderation_status) AS "targetModerationStatus",
        COALESCE(dp.moderated_at, dc.moderated_at) AS "targetModeratedAt",
        COALESCE(dp.moderation_reason, dc.moderation_reason) AS "targetModerationReason",
        COALESCE(dp.deleted_at, dc.deleted_at) AS "targetDeletedAt",
        COALESCE(dp.subject_id, cp.subject_id) AS "subjectId",
        s.legacy_mongo_id AS "subjectLegacyMongoId",
        s.name AS "subjectName",
        COALESCE(s.is_archived, FALSE) AS "subjectIsArchived"
      FROM content_reports r
      LEFT JOIN users rep ON rep.id = r.reporter_id
      LEFT JOIN users rev ON rev.id = r.reviewed_by
      LEFT JOIN discussion_posts dp ON dp.id = r.post_id
      LEFT JOIN discussion_comments dc ON dc.id = r.comment_id
      LEFT JOIN discussion_posts cp ON cp.id = dc.post_id
      LEFT JOIN users ta ON ta.id = COALESCE(dp.author_id, dc.author_id)
      LEFT JOIN subjects s ON s.id = COALESCE(dp.subject_id, cp.subject_id)
      WHERE r.id = $1::uuid
      LIMIT 1
    `,
    [reportPgId]
  );
  return result.rows[0] ?? null;
}

export async function listModerationReports(
  { status, targetType, reason, from, to, limit = 20, cursor = null },
  { executor } = {}
) {
  const db = resolvePgExecutor(executor);
  const params = [];
  const conditions = [];

  if (status) {
    params.push(status);
    conditions.push(`r.status = $${params.length}::report_status`);
  }
  if (targetType) {
    params.push(targetType);
    conditions.push(`r.target_type = $${params.length}::report_target_type`);
  }
  if (reason) {
    params.push(reason);
    conditions.push(`r.reason = $${params.length}::report_reason`);
  }
  if (from) {
    params.push(from);
    conditions.push(`r.created_at >= $${params.length}::timestamptz`);
  }
  if (to) {
    params.push(to);
    conditions.push(`r.created_at <= $${params.length}::timestamptz`);
  }
  if (cursor) {
    params.push(cursor.createdAt, cursor.id);
    const createdAtParam = params.length - 1;
    const idParam = params.length;
    conditions.push(`(r.created_at, r.id) < ($${createdAtParam}::timestamptz, $${idParam}::uuid)`);
  }

  params.push(limit + 1);
  const limitParam = params.length;
  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const [rowsRes, countsRes] = await Promise.all([
    db.query(
      `
        SELECT
          r.id,
          r.target_type AS "targetType",
          r.post_id AS "postId",
          r.comment_id AS "commentId",
          r.reporter_id AS "reporterId",
          rep.legacy_mongo_id AS "reporterLegacyMongoId",
          rep.username AS "reporterUsername",
          rep.name AS "reporterName",
          r.reason,
          r.details,
          r.status,
          r.created_at AS "createdAt",
          to_char(r.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "cursorCreatedAt",
          r.updated_at AS "updatedAt",
          dp.title AS "postTitle",
          dp.body AS "postBody",
          dc.body AS "commentBody",
          COALESCE(dp.author_id, dc.author_id) AS "targetAuthorId",
          ta.legacy_mongo_id AS "targetAuthorLegacyMongoId",
          ta.username AS "targetAuthorUsername",
          ta.name AS "targetAuthorName",
          COALESCE(dp.moderation_status, dc.moderation_status) AS "targetModerationStatus",
          COALESCE(dp.deleted_at, dc.deleted_at) AS "targetDeletedAt",
          COALESCE(dp.subject_id, cp.subject_id) AS "subjectId",
          s.legacy_mongo_id AS "subjectLegacyMongoId",
          s.name AS "subjectName",
          COALESCE(s.is_archived, FALSE) AS "subjectIsArchived"
        FROM content_reports r
        LEFT JOIN users rep ON rep.id = r.reporter_id
        LEFT JOIN discussion_posts dp ON dp.id = r.post_id
        LEFT JOIN discussion_comments dc ON dc.id = r.comment_id
        LEFT JOIN discussion_posts cp ON cp.id = dc.post_id
        LEFT JOIN users ta ON ta.id = COALESCE(dp.author_id, dc.author_id)
        LEFT JOIN subjects s ON s.id = COALESCE(dp.subject_id, cp.subject_id)
        ${whereClause}
        ORDER BY r.created_at DESC, r.id DESC
        LIMIT $${limitParam}
      `,
      params
    ),
    db.query(
      'SELECT status, COUNT(*)::int AS count FROM content_reports GROUP BY status'
    ),
  ]);

  const countsByStatus = {
    [REPORT_STATUSES.PENDING]: 0,
    [REPORT_STATUSES.UNDER_REVIEW]: 0,
    [REPORT_STATUSES.RESOLVED_ACTION_TAKEN]: 0,
    [REPORT_STATUSES.DISMISSED]: 0,
  };
  for (const row of countsRes.rows) {
    countsByStatus[row.status] = Number(row.count ?? 0);
  }

  return {
    rows: rowsRes.rows,
    countsByStatus,
  };
}

export async function updateReportStatusById(
  reportPgId,
  { status, reviewedByPgId, reviewedAt = null, resolutionNote = '' },
  { executor } = {}
) {
  assertUuid(reportPgId, 'reportId');
  assertUuid(reviewedByPgId, 'reviewedByPgId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      UPDATE content_reports
      SET status = $2::report_status,
          reviewed_by = $3::uuid,
          reviewed_at = $4::timestamptz,
          resolution_note = $5
      WHERE id = $1::uuid
      RETURNING
        id,
        status,
        reviewed_by AS "reviewedBy",
        reviewed_at AS "reviewedAt",
        resolution_note AS "resolutionNote",
        updated_at AS "updatedAt"
    `,
    [reportPgId, status, reviewedByPgId, reviewedAt, String(resolutionNote ?? '').trim()]
  );
  return result.rows[0] ?? null;
}

export async function findPostForModeration(postPgId, { executor } = {}) {
  assertUuid(postPgId, 'postId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      SELECT
        p.id,
        p.author_id AS "authorId",
        a.username AS "authorUsername",
        p.scope,
        p.subject_id AS "subjectId",
        s.name AS "subjectName",
        p.title,
        p.body,
        p.moderation_status AS "moderationStatus",
        p.moderated_at AS "moderatedAt",
        p.moderation_reason AS "moderationReason",
        p.deleted_at AS "deletedAt"
      FROM discussion_posts p
      LEFT JOIN users a ON a.id = p.author_id
      LEFT JOIN subjects s ON s.id = p.subject_id
      WHERE p.id = $1::uuid
      LIMIT 1
    `,
    [postPgId]
  );
  return result.rows[0] ?? null;
}

export async function updatePostModerationStatus(
  postPgId,
  { moderationStatus, moderatedByPgId = null, moderatedAt = null, moderationReason = '' },
  { executor } = {}
) {
  assertUuid(postPgId, 'postId');
  if (moderatedByPgId) assertUuid(moderatedByPgId, 'moderatedByPgId');
  const db = resolvePgExecutor(executor);
  try {
    const result = await db.query(
      `
        UPDATE discussion_posts
        SET moderation_status = $2::content_moderation_status,
            moderated_by = $3::uuid,
            moderated_at = $4::timestamptz,
            moderation_reason = $5
        WHERE id = $1::uuid
        RETURNING
          id,
          moderation_status AS "moderationStatus",
          moderated_at AS "moderatedAt",
          moderation_reason AS "moderationReason"
      `,
      [postPgId, moderationStatus, moderatedByPgId, moderatedAt, String(moderationReason ?? '').trim()]
    );
    return result.rows[0] ?? null;
  } catch (err) {
    throw translatePgConstraintError(err);
  }
}

export async function findCommentForModeration(commentPgId, { executor } = {}) {
  assertUuid(commentPgId, 'commentId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      SELECT
        c.id,
        c.post_id AS "postId",
        c.parent_comment_id AS "parentCommentId",
        c.author_id AS "authorId",
        a.username AS "authorUsername",
        c.body,
        c.moderation_status AS "moderationStatus",
        c.moderated_at AS "moderatedAt",
        c.moderation_reason AS "moderationReason",
        c.deleted_at AS "deletedAt",
        p.scope AS "postScope",
        p.subject_id AS "subjectId",
        s.name AS "subjectName",
        p.title AS "postTitle"
      FROM discussion_comments c
      LEFT JOIN users a ON a.id = c.author_id
      INNER JOIN discussion_posts p ON p.id = c.post_id
      LEFT JOIN subjects s ON s.id = p.subject_id
      WHERE c.id = $1::uuid
      LIMIT 1
    `,
    [commentPgId]
  );
  return result.rows[0] ?? null;
}

export async function lockChildCommentsForUpdate(parentCommentPgId, { executor } = {}) {
  assertUuid(parentCommentPgId, 'parentCommentId');
  const db = resolvePgExecutor(executor);
  await db.query(
    `
      SELECT id
      FROM discussion_comments
      WHERE parent_comment_id = $1::uuid
      ORDER BY id ASC
      FOR UPDATE
    `,
    [parentCommentPgId]
  );
}

export async function updateCommentModerationStatus(
  commentPgId,
  { moderationStatus, moderatedByPgId = null, moderatedAt = null, moderationReason = '' },
  { executor } = {}
) {
  assertUuid(commentPgId, 'commentId');
  if (moderatedByPgId) assertUuid(moderatedByPgId, 'moderatedByPgId');
  const db = resolvePgExecutor(executor);
  try {
    // When moderationStatus === 'REMOVED' on a parent comment, DB trigger
    // `trg_comments_cascade_parent_removal` cascades REMOVED to replies atomically.
    const result = await db.query(
      `
        UPDATE discussion_comments
        SET moderation_status = $2::content_moderation_status,
            moderated_by = $3::uuid,
            moderated_at = $4::timestamptz,
            moderation_reason = $5
        WHERE id = $1::uuid
        RETURNING
          id,
          post_id AS "postId",
          moderation_status AS "moderationStatus",
          moderated_at AS "moderatedAt",
          moderation_reason AS "moderationReason"
      `,
      [
        commentPgId,
        moderationStatus,
        moderatedByPgId,
        moderatedAt,
        String(moderationReason ?? '').trim(),
      ]
    );
    return result.rows[0] ?? null;
  } catch (err) {
    throw translatePgConstraintError(err);
  }
}

export async function insertAuditLog(
  {
    moderatorExternalId,
    moderatorUsernameSnapshot,
    action,
    targetType,
    postExternalId,
    commentExternalId = null,
    reportExternalId = null,
    targetExternalId,
    targetAuthorExternalId = null,
    targetAuthorUsernameSnapshot = '',
    targetSubjectExternalId = null,
    targetSubjectNameSnapshot = '',
    targetTitleSnapshot = null,
    targetBodySnapshot = '',
    reportReasonSnapshot = null,
    reportDetailsSnapshot = null,
    reason = '',
    previousState,
    newState,
  },
  { executor } = {}
) {
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      INSERT INTO moderation_audit_logs (
        moderator_external_id,
        moderator_username_snapshot,
        action,
        target_type,
        post_external_id,
        comment_external_id,
        report_external_id,
        target_external_id,
        target_author_external_id,
        target_author_username_snapshot,
        target_subject_external_id,
        target_subject_name_snapshot,
        target_title_snapshot,
        target_body_snapshot,
        report_reason_snapshot,
        report_details_snapshot,
        reason,
        previous_state,
        new_state
      )
      VALUES (
        $1::uuid, $2, $3::moderation_action, $4::audit_target_type,
        $5::uuid, $6::uuid, $7::uuid, $8::uuid,
        $9::uuid, $10, $11::uuid, $12,
        $13, $14, $15, $16,
        $17, $18, $19
      )
      RETURNING id
    `,
    [
      moderatorExternalId ?? null,
      String(moderatorUsernameSnapshot ?? ''),
      action,
      targetType,
      postExternalId ?? null,
      commentExternalId ?? null,
      reportExternalId ?? null,
      targetExternalId,
      targetAuthorExternalId ?? null,
      String(targetAuthorUsernameSnapshot ?? ''),
      targetSubjectExternalId ?? null,
      String(targetSubjectNameSnapshot ?? ''),
      targetTitleSnapshot ?? null,
      String(targetBodySnapshot ?? ''),
      reportReasonSnapshot ?? null,
      reportDetailsSnapshot ?? null,
      String(reason ?? ''),
      String(previousState),
      String(newState),
    ]
  );
  return result.rows[0];
}

export async function listAuditLogsForTarget(
  { targetType, targetExternalId, reportExternalId = null, limit = 25 },
  { executor } = {}
) {
  assertUuid(targetExternalId, 'targetExternalId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      SELECT ${AUDIT_LOG_SELECT}
      FROM moderation_audit_logs mal
      WHERE (mal.target_type = $1::audit_target_type AND mal.target_external_id = $2::uuid)
         OR ($3::uuid IS NOT NULL AND mal.report_external_id = $3::uuid)
      ORDER BY mal.created_at DESC, mal.id DESC
      LIMIT $4
    `,
    [targetType, targetExternalId, reportExternalId, limit]
  );
  return result.rows;
}

export async function listAuditLogs(
  { targetType, action, from, to, limit = 20, cursor = null },
  { executor } = {}
) {
  const db = resolvePgExecutor(executor);
  const params = [];
  const conditions = [];

  if (targetType) {
    params.push(targetType);
    conditions.push(`mal.target_type = $${params.length}::audit_target_type`);
  }
  if (action) {
    params.push(action);
    conditions.push(`mal.action = $${params.length}::moderation_action`);
  }
  if (from) {
    params.push(from);
    conditions.push(`mal.created_at >= $${params.length}::timestamptz`);
  }
  if (to) {
    params.push(to);
    conditions.push(`mal.created_at <= $${params.length}::timestamptz`);
  }
  if (cursor) {
    params.push(cursor.createdAt, cursor.id);
    const createdAtParam = params.length - 1;
    const idParam = params.length;
    conditions.push(`(mal.created_at, mal.id) < ($${createdAtParam}::timestamptz, $${idParam}::uuid)`);
  }

  params.push(limit + 1);
  const limitParam = params.length;
  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const result = await db.query(
    `
      SELECT ${AUDIT_LOG_SELECT}
      FROM moderation_audit_logs mal
      ${whereClause}
      ORDER BY mal.created_at DESC, mal.id DESC
      LIMIT $${limitParam}
    `,
    params
  );

  return result.rows;
}

export const socialModerationRepository = {
  createContentReport,
  findReportLockIds,
  lockReportByIdForUpdate,
  findReportDetailById,
  listModerationReports,
  updateReportStatusById,
  findPostForModeration,
  updatePostModerationStatus,
  findCommentForModeration,
  lockChildCommentsForUpdate,
  updateCommentModerationStatus,
  insertAuditLog,
  listAuditLogsForTarget,
  listAuditLogs,
};
