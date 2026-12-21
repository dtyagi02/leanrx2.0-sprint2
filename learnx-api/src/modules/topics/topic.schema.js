import { z } from 'zod';
import { objectIdSchema } from '../../utils/validationSchemas.js';
import { SUBJECT_DIFFICULTIES } from '../subjects/subject.constants.js';

export const topicPayloadSchema = z.object({
  subjectId: objectIdSchema('subjectId'),
  name: z
    .string({ required_error: 'Topic name is required' })
    .trim()
    .min(1, 'Topic name is required')
    .max(150, 'Topic name must be at most 150 characters'),
  description: z
    .string()
    .trim()
    .max(1000, 'Description must be at most 1000 characters')
    .nullable()
    .optional()
    .transform((val) => val ?? ''),
  order: z.coerce
    .number({ invalid_type_error: 'Order must be a number' })
    .int('Order must be an integer')
    .min(0, 'Order must be 0 or greater')
    .nullable()
    .optional()
    .transform((val) => val ?? 1),
  difficulty: z
    .enum(SUBJECT_DIFFICULTIES)
    .nullable()
    .optional()
    .transform((val) => val ?? null),
  estimatedMinutes: z
    .union([
      z.null(),
      z.coerce
        .number({ invalid_type_error: 'Estimated minutes must be a number' })
        .int('Estimated minutes must be an integer')
        .min(1, 'Estimated minutes must be at least 1')
        .max(1440, 'Estimated minutes must be at most 1440'),
    ])
    .optional()
    .transform((val) => val ?? null),
  prerequisites: z
    .string()
    .trim()
    .max(500, 'Prerequisites must be at most 500 characters')
    .nullable()
    .optional()
    .transform((val) => (val === '' || val === undefined ? null : val)),
});

export const topicQuerySchema = z.object({
  subjectId: z.preprocess(
    (val) => (val === '' ? undefined : val),
    objectIdSchema('subjectId').optional()
  ),
});
