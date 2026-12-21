import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  getModerationAuditLogs,
  getModerationReportDetail,
  getModerationReportsQueue,
  moderateComment,
  moderatePost,
  reviewModerationReport,
  submitStudentReport,
} from './socialModeration.service.js';

export const createStudentReport = asyncHandler(async (req, res) => {
  const created = await submitStudentReport({
    viewerPgId: req.user.pgId,
    targetType: req.body.targetType,
    targetId: req.body.targetId,
    reason: req.body.reason,
    details: req.body.details,
  });
  res.status(201).json(created);
});

export const getModerationReports = asyncHandler(async (req, res) => {
  const result = await getModerationReportsQueue(req.validatedQuery);
  res.json(result);
});

export const getModerationReportById = asyncHandler(async (req, res) => {
  const detail = await getModerationReportDetail(req.params.reportId);
  res.json(detail);
});

export const patchModerationReport = asyncHandler(async (req, res) => {
  const result = await reviewModerationReport({
    reportId: req.params.reportId,
    moderatorUser: req.user,
    status: req.body.status,
    contentAction: req.body.contentAction,
    resolutionNote: req.body.resolutionNote,
    expectedReportStatus: req.body.expectedReportStatus,
    expectedModerationStatus: req.body.expectedModerationStatus,
  });
  res.json(result);
});

export const patchModeratedPost = asyncHandler(async (req, res) => {
  const result = await moderatePost({
    postId: req.params.postId,
    moderatorUser: req.user,
    action: req.body.action,
    reason: req.body.reason,
    expectedModerationStatus: req.body.expectedModerationStatus,
  });
  res.json(result);
});

export const patchModeratedComment = asyncHandler(async (req, res) => {
  const result = await moderateComment({
    commentId: req.params.commentId,
    moderatorUser: req.user,
    action: req.body.action,
    reason: req.body.reason,
    expectedModerationStatus: req.body.expectedModerationStatus,
  });
  res.json(result);
});

export const listModerationAuditLogs = asyncHandler(async (req, res) => {
  const result = await getModerationAuditLogs(req.validatedQuery);
  res.json(result);
});
