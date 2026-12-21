import { z } from 'zod';
import { objectIdSchema } from '../../utils/validationSchemas.js';

export const createEnrollmentSchema = z.object({
  subjectId: objectIdSchema('subjectId'),
});
