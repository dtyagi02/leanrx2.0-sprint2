import { z } from 'zod';
import { objectIdSchema } from '../../utils/validationSchemas.js';
import { QUESTION_DIFFICULTIES } from './question.constants.js';

export const questionPayloadSchema = z.object({
  subjectId: objectIdSchema('subjectId'),
  topicId: objectIdSchema('topicId'),
  question: z
    .string({ required_error: 'Question text is required' })
    .trim()
    .min(1, 'Question text is required')
    .max(1000, 'Question text must be at most 1000 characters'),
  options: z
    .array(z.string().trim().min(1, 'Option cannot be blank').max(500), {
      required_error: 'Options are required',
    })
    .length(4, 'Question must contain exactly 4 options'),
  correctAnswer: z.coerce
    .number({
      required_error: 'Correct answer index is required',
      invalid_type_error: 'Correct answer must be a number between 0 and 3',
    })
    .int('Correct answer must be an integer')
    .min(0, 'Correct answer must be between 0 and 3')
    .max(3, 'Correct answer must be between 0 and 3'),
  explanation: z
    .string()
    .trim()
    .max(1000, 'Explanation must be at most 1000 characters')
    .nullable()
    .optional()
    .transform((val) => val ?? ''),
  difficulty: z
    .enum(QUESTION_DIFFICULTIES)
    .nullable()
    .optional()
    .transform((val) => val ?? null),
});

export const questionQuerySchema = z.object({
  topicId: z.preprocess(
    (val) => (val === '' ? undefined : val),
    objectIdSchema('topicId').optional()
  ),
});
