-- Up Migration
-- Baseline infrastructure extension required for server-side UUID generation (`gen_random_uuid()`).
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Down Migration
DROP EXTENSION IF EXISTS pgcrypto;
