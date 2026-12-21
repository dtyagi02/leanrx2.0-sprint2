import { z } from 'zod';

export const updateProfileSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Name is required')
      .max(100, 'Name must be at most 100 characters')
      .optional(),
    bio: z
      .string()
      .trim()
      .max(300, 'Bio must be at most 300 characters')
      .optional(),
  })
  .strict()
  .refine((data) => data.name !== undefined || data.bio !== undefined, {
    message: 'At least one profile field (name or bio) is required',
  });

export const profileSearchQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .max(50, 'Search query must be at most 50 characters')
    .optional(),
  limit: z.coerce.number().int().min(1).max(30).default(15),
  cursor: z.string().trim().optional(),
});
