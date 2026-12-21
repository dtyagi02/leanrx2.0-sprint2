import { z } from 'zod';
import { isValidObjectId } from '../../utils/objectId.js';
import { isValidUuid } from '../../utils/uuid.js';
import { DISCUSSION_SCOPES } from './socialDiscussion.constants.js';

export const createPostSchema = z
  .object({
    scope: z.enum([DISCUSSION_SCOPES.GENERAL, DISCUSSION_SCOPES.SUBJECT]),
    subjectId: z.string().trim().nullable().optional(),
    title: z
      .string({ required_error: 'Title is required' })
      .trim()
      .min(1, 'Title is required')
      .max(180, 'Title must be at most 180 characters'),
    body: z
      .string({ required_error: 'Body is required' })
      .trim()
      .min(1, 'Body is required')
      .max(4000, 'Body must be at most 4000 characters'),
  })
  .strict()
  .superRefine((data, ctx) => {
    const normalizedSubjectId = data.subjectId || null;
    if (data.scope === DISCUSSION_SCOPES.GENERAL && normalizedSubjectId !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['subjectId'],
        message: 'GENERAL posts must not specify a subjectId',
      });
    }
    if (data.scope === DISCUSSION_SCOPES.SUBJECT) {
      if (!normalizedSubjectId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['subjectId'],
          message: 'subjectId is required for SUBJECT posts',
        });
      } else if (!isValidObjectId(normalizedSubjectId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['subjectId'],
          message: 'Invalid subjectId format',
        });
      }
    }
  })
  .transform((data) => ({
    ...data,
    subjectId: data.scope === DISCUSSION_SCOPES.GENERAL ? null : data.subjectId,
  }));

export const updatePostSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'Title is required')
      .max(180, 'Title must be at most 180 characters')
      .optional(),
    body: z
      .string()
      .trim()
      .min(1, 'Body is required')
      .max(4000, 'Body must be at most 4000 characters')
      .optional(),
  })
  .strict()
  .refine((data) => data.title !== undefined || data.body !== undefined, {
    message: 'At least one field (title or body) is required',
  });

export const listPostsQuerySchema = z
  .object({
    feed: z.enum(['general', 'following', 'subject', 'author']).default('general'),
    subjectId: z.string().trim().optional(),
    authorId: z.string().trim().optional(),
    q: z
      .string()
      .trim()
      .max(100, 'Search query must be at most 100 characters')
      .optional()
      .transform((val) => (val ? val : undefined)),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    cursor: z.string().trim().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.feed === 'subject') {
      if (!data.subjectId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['subjectId'],
          message: 'subjectId is required when feed is subject',
        });
      } else if (!isValidObjectId(data.subjectId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['subjectId'],
          message: 'Invalid subjectId format',
        });
      }
    } else if (data.subjectId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['subjectId'],
        message: 'subjectId is only supported when feed is subject',
      });
    }

    if (data.feed === 'author') {
      if (!data.authorId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['authorId'],
          message: 'authorId is required when feed is author',
        });
      } else if (!isValidObjectId(data.authorId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['authorId'],
          message: 'Invalid authorId format',
        });
      }
    } else if (data.authorId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['authorId'],
        message: 'authorId is only supported when feed is author',
      });
    }
  });

const commentBodyField = z
  .string({ required_error: 'Comment body is required' })
  .trim()
  .min(1, 'Comment body is required')
  .max(2000, 'Comment must be at most 2000 characters');

export const createCommentSchema = z
  .object({
    body: commentBodyField,
    parentCommentId: z
      .string()
      .trim()
      .refine((val) => isValidUuid(val), 'Invalid parentCommentId format')
      .nullable()
      .optional(),
  })
  .strict();

export const createReplySchema = z
  .object({
    body: commentBodyField,
  })
  .strict();

export const updateCommentSchema = z
  .object({
    body: commentBodyField,
  })
  .strict();

export const listCommentsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().trim().optional(),
});
