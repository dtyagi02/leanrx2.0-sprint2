import { z } from 'zod';
import { isValidObjectId } from './objectId.js';

export const objectIdSchema = (label = 'id') =>
  z.string({ required_error: `${label} is required` }).trim().refine(isValidObjectId, {
    message: `Invalid ${label}: must be a valid ObjectId`,
  });

export const httpUrlSchema = (label = 'URL') =>
  z
    .string({ required_error: `${label} is required` })
    .trim()
    .refine(
      (value) => {
        try {
          const parsed = new URL(value);
          return parsed.protocol === 'http:' || parsed.protocol === 'https:';
        } catch {
          return false;
        }
      },
      { message: `${label} must be a valid http:// or https:// URL` }
    );

export const optionalHttpUrlSchema = (label = 'URL') =>
  z
    .union([z.null(), z.literal(''), httpUrlSchema(label)])
    .optional()
    .transform((val) => (val === '' || val === undefined ? null : val));
