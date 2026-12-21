import { z } from 'zod';
import { optionalHttpUrlSchema } from '../../utils/validationSchemas.js';
import { SUBJECT_DIFFICULTIES } from './subject.constants.js';

export const MAX_SUBJECT_PAGE_SIZE = 50;

export const subjectPayloadSchema = z.object({
  name: z
    .string({ required_error: 'Subject name is required' })
    .trim()
    .min(1, 'Subject name is required')
    .max(150, 'Subject name must be at most 150 characters'),
  description: z
    .string()
    .trim()
    .max(1000, 'Description must be at most 1000 characters')
    .nullable()
    .optional()
    .transform((val) => val ?? ''),
  image: optionalHttpUrlSchema('Thumbnail image URL'),
  difficulty: z
    .enum(SUBJECT_DIFFICULTIES)
    .nullable()
    .optional()
    .transform((val) => val ?? null),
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

export const subjectQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  search: z.string().trim().max(100).optional(),
  difficulty: z
    .preprocess(
      (val) => (val === '' ? undefined : val),
      z.enum(SUBJECT_DIFFICULTIES, {
        errorMap: () => ({ message: 'Difficulty must be Beginner, Intermediate, or Advanced' }),
      }).optional()
    ),
  page: optionalPositiveInt('page', 10000),
  limit: optionalPositiveInt('limit', MAX_SUBJECT_PAGE_SIZE),
});

export const archiveSubjectSchema = z
  .object({
    archived: z.boolean({
      required_error: 'archived must be a boolean',
      invalid_type_error: 'archived must be a boolean',
    }),
  })
  .strict();
