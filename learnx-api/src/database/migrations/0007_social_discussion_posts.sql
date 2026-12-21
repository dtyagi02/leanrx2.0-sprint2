-- Up Migration
ALTER TABLE subjects
  ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ NULL;

ALTER TABLE subjects
  ADD CONSTRAINT chk_subjects_archive_consistency
  CHECK (
    (is_archived = FALSE AND archived_at IS NULL)
    OR (is_archived = TRUE AND archived_at IS NOT NULL)
  );

CREATE INDEX idx_subjects_active_difficulty
  ON subjects (difficulty, created_at DESC)
  WHERE is_archived = FALSE;

CREATE TYPE discussion_scope AS ENUM ('GENERAL', 'SUBJECT');

CREATE TABLE discussion_posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  scope discussion_scope NOT NULL,
  subject_id UUID NULL REFERENCES subjects(id) ON DELETE RESTRICT,
  title VARCHAR(180) NOT NULL,
  body VARCHAR(4000) NOT NULL,
  deleted_at TIMESTAMPTZ NULL,
  deleted_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_posts_scope_subject
    CHECK (
      (scope = 'GENERAL' AND subject_id IS NULL)
      OR (scope = 'SUBJECT' AND subject_id IS NOT NULL)
    ),
  CONSTRAINT chk_posts_title_non_empty
    CHECK (char_length(btrim(title)) BETWEEN 1 AND 180),
  CONSTRAINT chk_posts_body_non_empty
    CHECK (char_length(btrim(body)) BETWEEN 1 AND 4000),
  CONSTRAINT chk_posts_soft_delete_consistency
    CHECK ((deleted_at IS NULL AND deleted_by IS NULL) OR deleted_at IS NOT NULL)
);

CREATE INDEX idx_posts_general_feed
  ON discussion_posts (created_at DESC, id DESC)
  WHERE scope = 'GENERAL' AND deleted_at IS NULL;

CREATE INDEX idx_posts_subject_feed
  ON discussion_posts (subject_id, created_at DESC, id DESC)
  WHERE scope = 'SUBJECT' AND deleted_at IS NULL;

CREATE INDEX idx_posts_author_feed
  ON discussion_posts (author_id, created_at DESC, id DESC)
  WHERE deleted_at IS NULL;

CREATE TRIGGER trg_discussion_posts_set_updated_at
  BEFORE UPDATE ON discussion_posts
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- Down Migration
DROP TRIGGER IF EXISTS trg_discussion_posts_set_updated_at ON discussion_posts;
DROP TABLE IF EXISTS discussion_posts;
DROP TYPE IF EXISTS discussion_scope;
DROP INDEX IF EXISTS idx_subjects_active_difficulty;
ALTER TABLE subjects DROP CONSTRAINT IF EXISTS chk_subjects_archive_consistency;
ALTER TABLE subjects
  DROP COLUMN IF EXISTS archived_at,
  DROP COLUMN IF EXISTS is_archived;
