import { z } from 'zod';
import { httpUrlSchema, objectIdSchema } from '../../utils/validationSchemas.js';
import { RESOURCE_TYPES } from './resource.constants.js';

export const resourcePayloadSchema = z.object({
  topicId: objectIdSchema('topicId'),
  title: z
    .string({ required_error: 'Title is required' })
    .trim()
    .min(1, 'Title is required')
    .max(200, 'Title must be at most 200 characters'),
  description: z
    .string()
    .trim()
    .max(1000, 'Description must be at most 1000 characters')
    .nullable()
    .optional()
    .transform((val) => val ?? ''),
  type: z
    .enum(RESOURCE_TYPES)
    .nullable()
    .optional()
    .transform((val) => val ?? null),
  url: httpUrlSchema('Resource URL'),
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
});

export const resourceQuerySchema = z.object({
  topicId: z.preprocess(
    (val) => (val === '' ? undefined : val),
    objectIdSchema('topicId').optional()
  ),
});
