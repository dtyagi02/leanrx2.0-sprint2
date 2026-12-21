-- Up Migration
CREATE TABLE discussion_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES discussion_posts(id) ON DELETE CASCADE,
  parent_comment_id UUID NULL,
  author_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  body VARCHAR(2000) NOT NULL,
  deleted_at TIMESTAMPTZ NULL,
  deleted_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_comments_id_post UNIQUE (id, post_id),
  CONSTRAINT fk_comments_parent_same_post
    FOREIGN KEY (parent_comment_id, post_id)
    REFERENCES discussion_comments(id, post_id)
    ON DELETE CASCADE,
  CONSTRAINT chk_comments_not_self_parent
    CHECK (parent_comment_id IS NULL OR parent_comment_id <> id),
  CONSTRAINT chk_comments_body_non_empty
    CHECK (char_length(btrim(body)) BETWEEN 1 AND 2000),
  CONSTRAINT chk_comments_soft_delete_consistency
    CHECK ((deleted_at IS NULL AND deleted_by IS NULL) OR deleted_at IS NOT NULL)
);

CREATE OR REPLACE FUNCTION enforce_single_reply_depth()
RETURNS TRIGGER AS $$
DECLARE
  v_parent_parent_id UUID;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.post_id IS DISTINCT FROM OLD.post_id
       OR NEW.parent_comment_id IS DISTINCT FROM OLD.parent_comment_id THEN
      RAISE EXCEPTION 'Cannot reassign comment post_id or parent_comment_id'
        USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.parent_comment_id IS NOT NULL THEN
    SELECT parent_comment_id
    INTO v_parent_parent_id
    FROM discussion_comments
    WHERE id = NEW.parent_comment_id
    FOR SHARE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Parent comment does not exist'
        USING ERRCODE = '23503';
    END IF;

    IF v_parent_parent_id IS NOT NULL THEN
      RAISE EXCEPTION 'Nested replies deeper than one level are not permitted'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_comments_enforce_single_reply_depth
  BEFORE INSERT OR UPDATE ON discussion_comments
  FOR EACH ROW
  EXECUTE FUNCTION enforce_single_reply_depth();

CREATE TRIGGER trg_discussion_comments_set_updated_at
  BEFORE UPDATE ON discussion_comments
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

CREATE INDEX idx_comments_post_top_level
  ON discussion_comments (post_id, created_at ASC, id ASC)
  WHERE parent_comment_id IS NULL;

CREATE INDEX idx_comments_parent_replies
  ON discussion_comments (parent_comment_id, created_at ASC, id ASC)
  WHERE parent_comment_id IS NOT NULL;

CREATE INDEX idx_comments_author_created
  ON discussion_comments (author_id, created_at DESC, id DESC)
  WHERE deleted_at IS NULL;

-- Down Migration
DROP INDEX IF EXISTS idx_comments_author_created;
DROP INDEX IF EXISTS idx_comments_parent_replies;
DROP INDEX IF EXISTS idx_comments_post_top_level;
DROP TRIGGER IF EXISTS trg_discussion_comments_set_updated_at ON discussion_comments;
DROP TRIGGER IF EXISTS trg_comments_enforce_single_reply_depth ON discussion_comments;
DROP FUNCTION IF EXISTS enforce_single_reply_depth();
DROP TABLE IF EXISTS discussion_comments;
