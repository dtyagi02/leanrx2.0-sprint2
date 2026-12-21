-- Up Migration
CREATE TYPE user_role AS ENUM ('STUDENT', 'ADMIN');

CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_mongo_id VARCHAR(24) UNIQUE,
  username VARCHAR(30) NOT NULL,
  name VARCHAR(100) NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  role user_role NOT NULL DEFAULT 'STUDENT',
  blocked BOOLEAN NOT NULL DEFAULT FALSE,
  token_version INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_users_legacy_mongo_id_hex
    CHECK (legacy_mongo_id IS NULL OR legacy_mongo_id ~ '^[0-9a-f]{24}$'),
  CONSTRAINT chk_users_username_length
    CHECK (char_length(username) BETWEEN 3 AND 30),
  CONSTRAINT chk_users_username_lowercase
    CHECK (username = LOWER(username)),
  CONSTRAINT chk_users_token_version_non_negative
    CHECK (token_version >= 0)
);

CREATE UNIQUE INDEX uq_users_username_ci ON users (LOWER(username));
CREATE INDEX idx_users_role ON users (role);

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_users_set_updated_at
  BEFORE UPDATE ON users
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- Down Migration
DROP TRIGGER IF EXISTS trg_users_set_updated_at ON users;
DROP FUNCTION IF EXISTS set_updated_at();
DROP TABLE IF EXISTS users;
DROP TYPE IF EXISTS user_role;
