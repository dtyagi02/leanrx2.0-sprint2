import { z } from 'zod';
import { isValidUuid } from '../../utils/uuid.js';
import {
  AUDIT_TARGET_TYPES,
  CONTENT_ACTIONS,
  MODERATION_ACTIONS,
  MODERATION_STATUSES,
  REPORT_REASONS,
  REPORT_STATUSES,
  REPORT_TARGET_TYPES,
} from './socialModeration.constants.js';

const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function parseIsoBound(rawValue, { isEnd = false } = {}) {
  if (rawValue === undefined || rawValue === null || rawValue === '') {
    return undefined;
  }
  const trimmed = String(rawValue).trim();
  if (!trimmed) {
    return undefined;
  }
  if (DATE_ONLY_REGEX.test(trimmed)) {
    const iso = isEnd ? `${trimmed}T23:59:59.999999Z` : `${trimmed}T00:00:00.000000Z`;
    const parsed = new Date(iso);
    return Number.isNaN(parsed.getTime()) ? null : iso;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toISOString();
}

export const createReportSchema = z
  .object({
    targetType: z.enum([REPORT_TARGET_TYPES.POST, REPORT_TARGET_TYPES.COMMENT]),
    targetId: z
      .string({ required_error: 'targetId is required' })
      .trim()
      .refine((val) => isValidUuid(val), 'Invalid targetId format'),
    reason: z.enum(REPORT_REASONS),
    details: z
      .string()
      .trim()
      .max(1000, 'Details must be at most 1000 characters')
      .optional()
      .default(''),
  })
  .strict();

export const listModerationReportsQuerySchema = z
  .object({
    status: z
      .enum([
        REPORT_STATUSES.PENDING,
        REPORT_STATUSES.UNDER_REVIEW,
        REPORT_STATUSES.RESOLVED_ACTION_TAKEN,
        REPORT_STATUSES.DISMISSED,
      ])
      .optional(),
    targetType: z.enum([REPORT_TARGET_TYPES.POST, REPORT_TARGET_TYPES.COMMENT]).optional(),
    reason: z.enum(REPORT_REASONS).optional(),
    from: z.string().trim().optional(),
    to: z.string().trim().optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    cursor: z.string().trim().optional(),
  })
  .superRefine((data, ctx) => {
    const fromIso = parseIsoBound(data.from, { isEnd: false });
    const toIso = parseIsoBound(data.to, { isEnd: true });
    if (fromIso === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['from'],
        message: 'Invalid from timestamp',
      });
    }
    if (toIso === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['to'],
        message: 'Invalid to timestamp',
      });
    }
    if (fromIso && toIso && new Date(fromIso).getTime() > new Date(toIso).getTime()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['from'],
        message: 'from must be less than or equal to to',
      });
    }
  })
  .transform((data) => ({
    ...data,
    from: parseIsoBound(data.from, { isEnd: false }),
    to: parseIsoBound(data.to, { isEnd: true }),
  }));

export const reviewReportSchema = z
  .object({
    status: z.enum([
      REPORT_STATUSES.UNDER_REVIEW,
      REPORT_STATUSES.RESOLVED_ACTION_TAKEN,
      REPORT_STATUSES.DISMISSED,
    ]),
    contentAction: z
      .enum([
        CONTENT_ACTIONS.NONE,
        CONTENT_ACTIONS.HIDE_CONTENT,
        CONTENT_ACTIONS.RESTORE_CONTENT,
        CONTENT_ACTIONS.REMOVE_CONTENT,
      ])
      .optional()
      .default(CONTENT_ACTIONS.NONE),
    resolutionNote: z
      .string()
      .trim()
      .max(1000, 'Resolution note must be at most 1000 characters')
      .optional()
      .default(''),
    expectedReportStatus: z
      .enum([
        REPORT_STATUSES.PENDING,
        REPORT_STATUSES.UNDER_REVIEW,
        REPORT_STATUSES.RESOLVED_ACTION_TAKEN,
        REPORT_STATUSES.DISMISSED,
      ])
      .optional(),
    expectedModerationStatus: z
      .enum([
        MODERATION_STATUSES.ACTIVE,
        MODERATION_STATUSES.HIDDEN,
        MODERATION_STATUSES.REMOVED,
      ])
      .optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (
      (data.status === REPORT_STATUSES.UNDER_REVIEW || data.status === REPORT_STATUSES.DISMISSED) &&
      data.contentAction !== CONTENT_ACTIONS.NONE
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['contentAction'],
        message: 'contentAction must be NONE when marking under review or dismissing',
      });
    }

    if (
      data.status === REPORT_STATUSES.RESOLVED_ACTION_TAKEN &&
      data.contentAction === CONTENT_ACTIONS.NONE
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['contentAction'],
        message: 'contentAction is required when resolving with action taken',
      });
    }

    if (
      (data.status === REPORT_STATUSES.DISMISSED ||
        data.status === REPORT_STATUSES.RESOLVED_ACTION_TAKEN) &&
      !data.resolutionNote.trim()
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['resolutionNote'],
        message: 'Resolution note is required when closing a report',
      });
    }
  });

export const moderateContentSchema = z
  .object({
    action: z.enum([
      CONTENT_ACTIONS.HIDE_CONTENT,
      CONTENT_ACTIONS.RESTORE_CONTENT,
      CONTENT_ACTIONS.REMOVE_CONTENT,
    ]),
    reason: z
      .string({ required_error: 'Reason is required' })
      .trim()
      .min(1, 'Reason is required')
      .max(500, 'Reason must be at most 500 characters'),
    expectedModerationStatus: z
      .enum([
        MODERATION_STATUSES.ACTIVE,
        MODERATION_STATUSES.HIDDEN,
        MODERATION_STATUSES.REMOVED,
      ])
      .optional(),
  })
  .strict();

export const listAuditLogsQuerySchema = z
  .object({
    targetType: z.enum([AUDIT_TARGET_TYPES.POST, AUDIT_TARGET_TYPES.COMMENT]).optional(),
    action: z
      .enum([
        MODERATION_ACTIONS.HIDE_CONTENT,
        MODERATION_ACTIONS.RESTORE_CONTENT,
        MODERATION_ACTIONS.REMOVE_CONTENT,
        MODERATION_ACTIONS.MARK_UNDER_REVIEW,
        MODERATION_ACTIONS.DISMISS_REPORT,
      ])
      .optional(),
    from: z.string().trim().optional(),
    to: z.string().trim().optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    cursor: z.string().trim().optional(),
  })
  .superRefine((data, ctx) => {
    const fromIso = parseIsoBound(data.from, { isEnd: false });
    const toIso = parseIsoBound(data.to, { isEnd: true });
    if (fromIso === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['from'],
        message: 'Invalid from timestamp',
      });
    }
    if (toIso === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['to'],
        message: 'Invalid to timestamp',
      });
    }
    if (fromIso && toIso && new Date(fromIso).getTime() > new Date(toIso).getTime()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['from'],
        message: 'from must be less than or equal to to',
      });
    }
  })
  .transform((data) => ({
    ...data,
    from: parseIsoBound(data.from, { isEnd: false }),
    to: parseIsoBound(data.to, { isEnd: true }),
  }));
