-- Up Migration

-- 1. Single designated social moderator capability on users
ALTER TABLE users
  ADD COLUMN can_moderate_social BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE users
  ADD CONSTRAINT chk_users_moderator_must_be_admin
  CHECK (NOT can_moderate_social OR role = 'ADMIN');

CREATE UNIQUE INDEX uq_users_single_social_moderator
  ON users (can_moderate_social)
  WHERE can_moderate_social = TRUE;

-- 2. Social moderation enums (Decision D: no subject purge enum values or schema)
CREATE TYPE content_moderation_status AS ENUM ('ACTIVE', 'HIDDEN', 'REMOVED');
CREATE TYPE report_target_type AS ENUM ('POST', 'COMMENT');
CREATE TYPE audit_target_type AS ENUM ('POST', 'COMMENT');
CREATE TYPE report_reason AS ENUM (
  'SPAM',
  'HARASSMENT',
  'HATE_SPEECH',
  'MISINFORMATION',
  'OFF_TOPIC',
  'INAPPROPRIATE_CONTENT',
  'OTHER'
);
CREATE TYPE report_status AS ENUM (
  'PENDING',
  'UNDER_REVIEW',
  'RESOLVED_ACTION_TAKEN',
  'DISMISSED'
);
CREATE TYPE moderation_action AS ENUM (
  'HIDE_CONTENT',
  'RESTORE_CONTENT',
  'REMOVE_CONTENT',
  'MARK_UNDER_REVIEW',
  'DISMISS_REPORT'
);

-- Shared DB-level protection against reactivating permanently REMOVED content
CREATE OR REPLACE FUNCTION prevent_removed_content_reactivation()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.moderation_status = 'REMOVED'
     AND NEW.moderation_status IS DISTINCT FROM 'REMOVED' THEN
    RAISE EXCEPTION 'Permanently removed content cannot be restored'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 3. Extend discussion_posts with moderation columns, constraints, trigger, and refined partial indexes
ALTER TABLE discussion_posts
  ADD COLUMN moderation_status content_moderation_status NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN moderated_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN moderated_at TIMESTAMPTZ NULL,
  ADD COLUMN moderation_reason VARCHAR(500) NOT NULL DEFAULT '';

ALTER TABLE discussion_posts
  ADD CONSTRAINT chk_posts_moderation_consistency
  CHECK (
    (moderation_status = 'ACTIVE' AND moderated_at IS NULL)
    OR (
      moderation_status IN ('HIDDEN', 'REMOVED')
      AND moderated_at IS NOT NULL
      AND char_length(btrim(moderation_reason)) > 0
    )
  );

CREATE TRIGGER trg_posts_prevent_removed_reactivation
  BEFORE UPDATE ON discussion_posts
  FOR EACH ROW
  EXECUTE FUNCTION prevent_removed_content_reactivation();

DROP INDEX IF EXISTS idx_posts_general_feed;
DROP INDEX IF EXISTS idx_posts_subject_feed;
DROP INDEX IF EXISTS idx_posts_author_feed;

CREATE INDEX idx_posts_general_feed
  ON discussion_posts (created_at DESC, id DESC)
  WHERE scope = 'GENERAL' AND deleted_at IS NULL AND moderation_status = 'ACTIVE';

CREATE INDEX idx_posts_subject_feed
  ON discussion_posts (subject_id, created_at DESC, id DESC)
  WHERE scope = 'SUBJECT' AND deleted_at IS NULL AND moderation_status = 'ACTIVE';

CREATE INDEX idx_posts_author_feed
  ON discussion_posts (author_id, created_at DESC, id DESC)
  WHERE deleted_at IS NULL AND moderation_status = 'ACTIVE';

CREATE INDEX idx_posts_moderation_state
  ON discussion_posts (moderation_status, updated_at DESC, id DESC)
  WHERE moderation_status <> 'ACTIVE';

-- 4. Extend discussion_comments with moderation columns, triggers, and refined indexes
ALTER TABLE discussion_comments
  ADD COLUMN moderation_status content_moderation_status NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN moderated_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN moderated_at TIMESTAMPTZ NULL,
  ADD COLUMN moderation_reason VARCHAR(500) NOT NULL DEFAULT '';

ALTER TABLE discussion_comments
  ADD CONSTRAINT chk_comments_moderation_consistency
  CHECK (
    (moderation_status = 'ACTIVE' AND moderated_at IS NULL)
    OR (
      moderation_status IN ('HIDDEN', 'REMOVED')
      AND moderated_at IS NOT NULL
      AND char_length(btrim(moderation_reason)) > 0
    )
  );

CREATE TRIGGER trg_comments_prevent_removed_reactivation
  BEFORE UPDATE ON discussion_comments
  FOR EACH ROW
  EXECUTE FUNCTION prevent_removed_content_reactivation();

-- Decision C: when a top-level comment is permanently REMOVED by a moderator, cascade REMOVED to child replies
-- without modifying stored body text or author deleted_at/deleted_by metadata.
CREATE OR REPLACE FUNCTION cascade_parent_comment_removal()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.parent_comment_id IS NULL
     AND OLD.moderation_status IS DISTINCT FROM 'REMOVED'
     AND NEW.moderation_status = 'REMOVED' THEN
    UPDATE discussion_comments
    SET moderation_status = 'REMOVED',
        moderated_by = COALESCE(NEW.moderated_by, moderated_by),
        moderated_at = COALESCE(NEW.moderated_at, NOW()),
        moderation_reason = CASE
          WHEN char_length(btrim(NEW.moderation_reason)) > 0 THEN NEW.moderation_reason
          ELSE moderation_reason
        END
    WHERE parent_comment_id = NEW.id
      AND moderation_status <> 'REMOVED';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_comments_cascade_parent_removal
  AFTER UPDATE ON discussion_comments
  FOR EACH ROW
  EXECUTE FUNCTION cascade_parent_comment_removal();

-- Decision C: atomic soft-deletion of a comment and (when top-level) all active child replies without placeholders.
-- Preserves Phase 4 behavior during Phase 7.1 until Phase 7.2 wires softDeleteCommentById and removes placeholders.
CREATE OR REPLACE FUNCTION soft_delete_discussion_comment_thread(
  p_comment_id UUID,
  p_deleted_by UUID DEFAULT NULL
)
RETURNS TABLE (
  id UUID,
  post_id UUID,
  parent_comment_id UUID,
  deleted_at TIMESTAMPTZ,
  deleted_by UUID
) AS $$
DECLARE
  v_parent_comment_id UUID;
  v_existing_deleted_at TIMESTAMPTZ;
  v_now TIMESTAMPTZ := NOW();
BEGIN
  SELECT dc.parent_comment_id, dc.deleted_at
  INTO v_parent_comment_id, v_existing_deleted_at
  FROM discussion_comments dc
  WHERE dc.id = p_comment_id
  FOR UPDATE;

  IF NOT FOUND OR v_existing_deleted_at IS NOT NULL THEN
    RETURN;
  END IF;

  IF v_parent_comment_id IS NULL THEN
    PERFORM 1
    FROM discussion_comments child
    WHERE child.parent_comment_id = p_comment_id
    ORDER BY child.id ASC
    FOR UPDATE;
  END IF;

  RETURN QUERY
  UPDATE discussion_comments dc
  SET deleted_at = v_now,
      deleted_by = p_deleted_by
  WHERE dc.deleted_at IS NULL
    AND (
      dc.id = p_comment_id
      OR (v_parent_comment_id IS NULL AND dc.parent_comment_id = p_comment_id)
    )
  RETURNING dc.id, dc.post_id, dc.parent_comment_id, dc.deleted_at, dc.deleted_by;
END;
$$ LANGUAGE plpgsql;

DROP INDEX IF EXISTS idx_comments_author_created;
CREATE INDEX idx_comments_active_author
  ON discussion_comments (author_id, created_at DESC, id DESC)
  WHERE deleted_at IS NULL AND moderation_status = 'ACTIVE';

CREATE INDEX idx_comments_moderation_state
  ON discussion_comments (moderation_status, updated_at DESC, id DESC)
  WHERE moderation_status <> 'ACTIVE';

-- 5. Content reports (Decision B: no automatic report resolution triggers on target status changes)
CREATE TABLE content_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  target_type report_target_type NOT NULL,
  post_id UUID NULL REFERENCES discussion_posts(id) ON DELETE CASCADE,
  comment_id UUID NULL REFERENCES discussion_comments(id) ON DELETE CASCADE,
  reporter_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  reason report_reason NOT NULL,
  details VARCHAR(1000) NOT NULL DEFAULT '',
  status report_status NOT NULL DEFAULT 'PENDING',
  reviewed_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ NULL,
  resolution_note VARCHAR(1000) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_reports_target_xor CHECK (
    (target_type = 'POST' AND post_id IS NOT NULL AND comment_id IS NULL)
    OR (target_type = 'COMMENT' AND comment_id IS NOT NULL AND post_id IS NULL)
  ),
  CONSTRAINT chk_reports_details_length CHECK (
    char_length(details) <= 1000
  ),
  CONSTRAINT chk_reports_resolution_consistency CHECK (
    (status IN ('PENDING', 'UNDER_REVIEW') AND reviewed_at IS NULL AND char_length(btrim(resolution_note)) = 0)
    OR (status IN ('DISMISSED', 'RESOLVED_ACTION_TAKEN') AND reviewed_at IS NOT NULL AND char_length(btrim(resolution_note)) > 0)
  )
);

CREATE TRIGGER trg_content_reports_set_updated_at
  BEFORE UPDATE ON content_reports
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

CREATE UNIQUE INDEX uq_reports_open_post_reporter
  ON content_reports (reporter_id, post_id)
  WHERE target_type = 'POST'
    AND reporter_id IS NOT NULL
    AND status IN ('PENDING', 'UNDER_REVIEW');

CREATE UNIQUE INDEX uq_reports_open_comment_reporter
  ON content_reports (reporter_id, comment_id)
  WHERE target_type = 'COMMENT'
    AND reporter_id IS NOT NULL
    AND status IN ('PENDING', 'UNDER_REVIEW');

CREATE INDEX idx_reports_status_created
  ON content_reports (status, created_at DESC, id DESC);

CREATE INDEX idx_reports_all_created
  ON content_reports (created_at DESC, id DESC);

CREATE INDEX idx_reports_target_type_created
  ON content_reports (target_type, created_at DESC, id DESC);

CREATE INDEX idx_reports_post
  ON content_reports (post_id)
  WHERE post_id IS NOT NULL;

CREATE INDEX idx_reports_comment
  ON content_reports (comment_id)
  WHERE comment_id IS NOT NULL;

-- 6. Zero-FK append-only moderation audit logs
CREATE TABLE moderation_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  moderator_external_id UUID NULL,
  moderator_username_snapshot VARCHAR(30) NOT NULL DEFAULT '',
  action moderation_action NOT NULL,
  target_type audit_target_type NOT NULL,
  post_external_id UUID NULL,
  comment_external_id UUID NULL,
  report_external_id UUID NULL,
  target_external_id UUID NOT NULL,
  target_author_external_id UUID NULL,
  target_author_username_snapshot VARCHAR(30) NOT NULL DEFAULT '',
  target_subject_external_id UUID NULL,
  target_subject_name_snapshot VARCHAR(150) NOT NULL DEFAULT '',
  target_title_snapshot VARCHAR(180) NULL,
  target_body_snapshot VARCHAR(4000) NOT NULL DEFAULT '',
  report_reason_snapshot VARCHAR(40) NULL,
  report_details_snapshot VARCHAR(1000) NULL,
  reason VARCHAR(1000) NOT NULL DEFAULT '',
  previous_state VARCHAR(40) NOT NULL,
  new_state VARCHAR(40) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_mod_audit_target_references CHECK (
    (target_type = 'POST' AND post_external_id = target_external_id AND comment_external_id IS NULL)
    OR (target_type = 'COMMENT' AND post_external_id IS NOT NULL AND comment_external_id = target_external_id)
  ),
  CONSTRAINT chk_mod_audit_states_non_empty CHECK (
    char_length(btrim(previous_state)) > 0
    AND char_length(btrim(new_state)) > 0
  )
);

CREATE OR REPLACE FUNCTION prevent_moderation_audit_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'TRUNCATE' THEN
    RAISE EXCEPTION 'moderation_audit_logs cannot be truncated'
      USING ERRCODE = '42501';
  END IF;
  RAISE EXCEPTION 'moderation_audit_logs rows are immutable and append-only'
    USING ERRCODE = '42501';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_moderation_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON moderation_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION prevent_moderation_audit_mutation();

CREATE TRIGGER trg_moderation_audit_logs_no_truncate
  BEFORE TRUNCATE ON moderation_audit_logs
  FOR EACH STATEMENT
  EXECUTE FUNCTION prevent_moderation_audit_mutation();

REVOKE UPDATE, DELETE, TRUNCATE ON moderation_audit_logs FROM PUBLIC;

CREATE INDEX idx_mod_audit_created
  ON moderation_audit_logs (created_at DESC, id DESC);

CREATE INDEX idx_mod_audit_target
  ON moderation_audit_logs (target_type, target_external_id, created_at DESC);

CREATE INDEX idx_mod_audit_post
  ON moderation_audit_logs (post_external_id, created_at DESC)
  WHERE post_external_id IS NOT NULL;

CREATE INDEX idx_mod_audit_report
  ON moderation_audit_logs (report_external_id, created_at DESC)
  WHERE report_external_id IS NOT NULL;

-- Down Migration

DROP INDEX IF EXISTS idx_mod_audit_report;
DROP INDEX IF EXISTS idx_mod_audit_post;
DROP INDEX IF EXISTS idx_mod_audit_target;
DROP INDEX IF EXISTS idx_mod_audit_created;

DROP TRIGGER IF EXISTS trg_moderation_audit_logs_no_truncate ON moderation_audit_logs;
DROP TRIGGER IF EXISTS trg_moderation_audit_logs_immutable ON moderation_audit_logs;
DROP FUNCTION IF EXISTS prevent_moderation_audit_mutation();
DROP TABLE IF EXISTS moderation_audit_logs;

DROP TRIGGER IF EXISTS trg_content_reports_set_updated_at ON content_reports;
DROP TABLE IF EXISTS content_reports;

DROP INDEX IF EXISTS idx_comments_moderation_state;
DROP INDEX IF EXISTS idx_comments_active_author;
CREATE INDEX idx_comments_author_created
  ON discussion_comments (author_id, created_at DESC, id DESC)
  WHERE deleted_at IS NULL;

DROP FUNCTION IF EXISTS soft_delete_discussion_comment_thread(UUID, UUID);
DROP TRIGGER IF EXISTS trg_comments_cascade_parent_removal ON discussion_comments;
DROP FUNCTION IF EXISTS cascade_parent_comment_removal();
DROP TRIGGER IF EXISTS trg_comments_prevent_removed_reactivation ON discussion_comments;
ALTER TABLE discussion_comments
  DROP CONSTRAINT IF EXISTS chk_comments_moderation_consistency,
  DROP COLUMN IF EXISTS moderation_reason,
  DROP COLUMN IF EXISTS moderated_at,
  DROP COLUMN IF EXISTS moderated_by,
  DROP COLUMN IF EXISTS moderation_status;

DROP INDEX IF EXISTS idx_posts_moderation_state;
DROP INDEX IF EXISTS idx_posts_author_feed;
DROP INDEX IF EXISTS idx_posts_subject_feed;
DROP INDEX IF EXISTS idx_posts_general_feed;
CREATE INDEX idx_posts_general_feed
  ON discussion_posts (created_at DESC, id DESC)
  WHERE scope = 'GENERAL' AND deleted_at IS NULL;
CREATE INDEX idx_posts_subject_feed
  ON discussion_posts (subject_id, created_at DESC, id DESC)
  WHERE scope = 'SUBJECT' AND deleted_at IS NULL;
CREATE INDEX idx_posts_author_feed
  ON discussion_posts (author_id, created_at DESC, id DESC)
  WHERE deleted_at IS NULL;

DROP TRIGGER IF EXISTS trg_posts_prevent_removed_reactivation ON discussion_posts;
ALTER TABLE discussion_posts
  DROP CONSTRAINT IF EXISTS chk_posts_moderation_consistency,
  DROP COLUMN IF EXISTS moderation_reason,
  DROP COLUMN IF EXISTS moderated_at,
  DROP COLUMN IF EXISTS moderated_by,
  DROP COLUMN IF EXISTS moderation_status;

DROP FUNCTION IF EXISTS prevent_removed_content_reactivation();

DROP TYPE IF EXISTS moderation_action;
DROP TYPE IF EXISTS report_status;
DROP TYPE IF EXISTS report_reason;
DROP TYPE IF EXISTS audit_target_type;
DROP TYPE IF EXISTS report_target_type;
DROP TYPE IF EXISTS content_moderation_status;

DROP INDEX IF EXISTS uq_users_single_social_moderator;
ALTER TABLE users
  DROP CONSTRAINT IF EXISTS chk_users_moderator_must_be_admin,
  DROP COLUMN IF EXISTS can_moderate_social;
