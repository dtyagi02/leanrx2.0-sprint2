-- Up Migration
CREATE TABLE discussion_post_likes (
  post_id UUID NOT NULL REFERENCES discussion_posts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT pk_discussion_post_likes PRIMARY KEY (post_id, user_id)
);

CREATE INDEX idx_discussion_post_likes_user_post
  ON discussion_post_likes (user_id, post_id, created_at DESC);

-- Down Migration
DROP INDEX IF EXISTS idx_discussion_post_likes_user_post;
DROP TABLE IF EXISTS discussion_post_likes;
