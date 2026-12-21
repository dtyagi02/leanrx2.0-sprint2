import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ENV_FILE_PATH = path.resolve(__dirname, '../../.env');

// Resolve learnx-api/.env deterministically regardless of caller process.cwd()
// (e.g., running Vitest or scripts from the monorepo root with --prefix).
dotenv.config({ path: ENV_FILE_PATH, quiet: true });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  JWT_SECRET: z
    .string()
    .min(16, 'JWT_SECRET must be at least 16 characters')
    .default('dev-learnx-jwt-secret-change-in-production-32chars'),
  JWT_EXPIRES_IN: z.string().min(1).default('7d'),
  COOKIE_NAME: z.string().min(1).default('learnx_token'),
  CORS_ALLOWED_ORIGINS: z
    .string()
    .default('http://localhost:5000,http://localhost:5001,http://localhost:5002'),
  SEED_DEMO_ACCOUNTS: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((value) => {
      if (value === undefined) return undefined;
      if (typeof value === 'boolean') return value;
      return value.trim().toLowerCase() === 'true';
    }),
  DEMO_ADMIN_USERNAME: z.string().min(3).max(30).default('admin'),
  DEMO_ADMIN_PASSWORD: z.string().min(8).max(128).default('Admin@123'),
  DEMO_STUDENT_USERNAME: z.string().min(3).max(30).default('student'),
  DEMO_STUDENT_PASSWORD: z.string().min(8).max(128).default('Student@123'),
  PGHOST: z.string().trim().min(1).default('localhost'),
  PGPORT: z.coerce.number().int().min(1).max(65535).default(5432),
  PGDATABASE: z.string().trim().min(1).default('learnx'),
  PG_TEST_DATABASE: z.string().trim().min(1).default('learnx_test'),
  PGUSER: z.string().trim().min(1).default('postgres'),
  PGPASSWORD: z.string().default(''),
  PGPOOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  PG_IDLE_TIMEOUT_MS: z.coerce.number().int().min(0).default(30000),
  PG_CONNECTION_TIMEOUT_MS: z.coerce.number().int().min(100).default(5000),
});

/**
 * Parses and validates runtime configuration from process.env (or overrides for tests).
 * Rejects unsafe production defaults.
 */
export function loadEnv(overrides = {}) {
  const parsed = envSchema.parse({ ...process.env, ...overrides });

  if (
    parsed.NODE_ENV === 'production' &&
    parsed.JWT_SECRET === 'dev-learnx-jwt-secret-change-in-production-32chars'
  ) {
    throw new Error('JWT_SECRET must be explicitly configured in production');
  }

  const allowedOrigins = parsed.CORS_ALLOWED_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  // Demo seeding defaults to enabled in development only, unless explicitly toggled.
  const shouldSeedDemoAccounts =
    parsed.SEED_DEMO_ACCOUNTS !== undefined
      ? parsed.SEED_DEMO_ACCOUNTS
      : parsed.NODE_ENV === 'development';

  return {
    ...parsed,
    allowedOrigins,
    shouldSeedDemoAccounts,
  };
}

export const env = loadEnv();
