import { z } from 'zod';
import { objectIdSchema } from '../../utils/validationSchemas.js';
import { QUIZ_TYPES } from './quizAttempt.constants.js';

export const MAX_ATTEMPT_PAGE_SIZE = 50;

const submittedQuestionResultSchema = z.object({
  questionId: objectIdSchema('questionId'),
  subjectId: objectIdSchema('subjectId').nullable().optional(),
  topicId: objectIdSchema('topicId').nullable().optional(),
  selectedAnswer: z
    .union([
      z.null(),
      z
        .number({ invalid_type_error: 'selectedAnswer must be a number' })
        .int('selectedAnswer must be an integer')
        .min(-1, 'selectedAnswer must be -1 (unanswered) or an option index 0..3')
        .max(3, 'selectedAnswer must be -1 (unanswered) or an option index 0..3'),
    ])
    .optional()
    .transform((val) => (val === undefined || val === null ? -1 : val)),
});

export const submitQuizAttemptSchema = z
  .object({
    subjectId: objectIdSchema('subjectId'),
    topicId: z.preprocess(
      (val) => (val === '' || val === undefined ? null : val),
      objectIdSchema('topicId').nullable()
    ),
    quizType: z.enum(Object.values(QUIZ_TYPES), {
      errorMap: () => ({ message: 'quizType must be SUBJECT or TOPIC' }),
    }),
    questionResults: z
      .array(submittedQuestionResultSchema, {
        required_error: 'questionResults are required',
      })
      .min(1, 'Quiz submission must contain at least one question result'),
  })
  .superRefine((data, ctx) => {
    if (data.quizType === QUIZ_TYPES.TOPIC && !data.topicId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['topicId'],
        message: 'Topic quizzes require a topicId',
      });
    }
    if (data.quizType === QUIZ_TYPES.SUBJECT && data.topicId !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['topicId'],
        message: 'Subject quizzes must not specify a topicId',
      });
    }
  });

const optionalPositiveInt = (label, max) =>
  z.preprocess(
    (val) => (val === undefined || val === '' ? undefined : val),
    z.coerce
      .number({ invalid_type_error: `${label} must be a number` })
      .int(`${label} must be an integer`)
      .min(1, `${label} must be at least 1`)
      .max(max, `${label} must be at most ${max}`)
      .optional()
  );

export const quizAttemptQuerySchema = z.object({
  subjectId: z.preprocess(
    (val) => (val === '' ? undefined : val),
    objectIdSchema('subjectId').optional()
  ),
  topicId: z.preprocess(
    (val) => (val === '' ? undefined : val),
    objectIdSchema('topicId').optional()
  ),
  page: optionalPositiveInt('page', 10000),
  limit: optionalPositiveInt('limit', MAX_ATTEMPT_PAGE_SIZE),
});

export const adminQuizAttemptQuerySchema = quizAttemptQuerySchema.extend({
  studentId: z.preprocess(
    (val) => (val === '' ? undefined : val),
    objectIdSchema('studentId').optional()
  ),
});

