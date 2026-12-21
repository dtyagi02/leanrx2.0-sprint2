-- Up Migration
ALTER TABLE users
  ADD COLUMN bio VARCHAR(300) NOT NULL DEFAULT '',
  ADD CONSTRAINT chk_users_bio_length CHECK (char_length(bio) <= 300);

CREATE INDEX idx_users_active_students_search_keyset
  ON users (LOWER(username), id)
  WHERE role = 'STUDENT' AND blocked = FALSE;

CREATE TABLE student_follows (
  follower_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  following_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (follower_id, following_id),
  CONSTRAINT chk_student_follows_no_self_follow
    CHECK (follower_id <> following_id)
);

CREATE INDEX idx_student_follows_follower_created
  ON student_follows (follower_id, created_at DESC, following_id DESC);

CREATE INDEX idx_student_follows_following_created
  ON student_follows (following_id, created_at DESC, follower_id DESC);

-- Down Migration
DROP INDEX IF EXISTS idx_student_follows_following_created;
DROP INDEX IF EXISTS idx_student_follows_follower_created;
DROP TABLE IF EXISTS student_follows;
DROP INDEX IF EXISTS idx_users_active_students_search_keyset;
ALTER TABLE users
  DROP CONSTRAINT IF EXISTS chk_users_bio_length,
  DROP COLUMN IF EXISTS bio;
