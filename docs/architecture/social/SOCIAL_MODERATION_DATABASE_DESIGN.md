# LearnX Social Development — Phase 7 Moderation Database Design (`0010`)

**Status:** Phase 7.0 Design Specification ONLY (**Migration `0010` NOT Created or Executed**)  
**Preserved Baseline:** Migrations `0001`–`0009` remain untouched (`discussion_post_likes` verified in `0009`).

---

## 1. Proposed Migration `0010_social_content_reports_and_moderation.sql` Decisions

1. **Extend `users` (`can_moderate_social`):**
   - Add `can_moderate_social BOOLEAN NOT NULL DEFAULT FALSE` (seeded `ADMIN` granted `TRUE`, explicitly isolating LMS `ADMIN` vs social moderator capability).
2. **Extend `discussion_posts` & `discussion_comments` with Moderation State:**
   - Why columns on existing tables (instead of sidecar status table): avoids extra joins on every hot feed/comment read path and lets partial feed indexes include `AND moderation_status = 'ACTIVE'` directly.
   - Columns added to both `discussion_posts` and `discussion_comments`:
     - `moderation_status content_moderation_status NOT NULL DEFAULT 'ACTIVE'` (`'ACTIVE' | 'HIDDEN' | 'REMOVED'`)
     - `moderated_by UUID NULL REFERENCES users(id) ON DELETE SET NULL`
     - `moderated_at TIMESTAMPTZ NULL`
     - `moderation_reason VARCHAR(500) NOT NULL DEFAULT ''`
   - **Check constraints:**
     - `chk_posts_moderation_consistency` / `chk_comments_moderation_consistency`:
       `(moderation_status = 'ACTIVE' AND moderated_at IS NULL) OR (moderation_status IN ('HIDDEN', 'REMOVED') AND moderated_at IS NOT NULL AND char_length(btrim(moderation_reason)) > 0)`
     - Note: When `RESTORE_CONTENT` returns `HIDDEN -> ACTIVE`, `moderated_at` resets to `NULL` (while historical restore action & reason live permanently in `moderation_audit_logs`).
   - **DB-Level State-Transition Protection Trigger (`prevent_removed_content_reactivation`):**
     - `BEFORE UPDATE` on `discussion_posts` and `discussion_comments`: if `OLD.moderation_status = 'REMOVED'` and `NEW.moderation_status IS DISTINCT FROM 'REMOVED'`, `RAISE EXCEPTION 'Permanently removed content cannot be restored' USING ERRCODE = '23514'`.
3. **Separate Reports Table (`content_reports` / `social_content_reports` Evaluation):**
   - Aligning with Phases 1.1–6 architecture documentation, keep table name **`content_reports`** (matching `SOCIAL_DATABASE_DESIGN.md` & `SOCIAL_TEST_STRATEGY.md`; dedicated to social `POST`/`COMMENT` reports via `target_type`).
   - Columns: `id` (`UUID PK`), `target_type` (`report_target_type`), `post_id` (`REFERENCES discussion_posts(id) ON DELETE CASCADE`), `comment_id` (`REFERENCES discussion_comments(id) ON DELETE CASCADE`), `reporter_id` (`UUID NULL REFERENCES users(id) ON DELETE SET NULL`), `reason` (`report_reason`), `details` (`VARCHAR(1000) NOT NULL DEFAULT ''`), `status` (`report_status NOT NULL DEFAULT 'PENDING'`), `reviewed_by` (`UUID NULL REFERENCES users(id) ON DELETE SET NULL`), `reviewed_at` (`TIMESTAMPTZ NULL`), `resolution_note` (`VARCHAR(1000) NOT NULL DEFAULT ''`), `created_at`, `updated_at`.
   - Constraints: `chk_reports_target_xor` + `chk_reports_resolution_consistency`.
   - Partial unique open-report indexes preventing concurrent duplicate open reports per student:
     - `uq_reports_open_post_reporter ON content_reports (reporter_id, post_id) WHERE target_type = 'POST' AND reporter_id IS NOT NULL AND status IN ('PENDING', 'UNDER_REVIEW')`
     - `uq_reports_open_comment_reporter ON content_reports (reporter_id, comment_id) WHERE target_type = 'COMMENT' AND reporter_id IS NOT NULL AND status IN ('PENDING', 'UNDER_REVIEW')`
4. **Separate Immutable Audit Table (`moderation_audit_logs`):**
   - **Zero Foreign Keys:** All entity IDs (`moderator_external_id`, `post_external_id`, `comment_external_id`, `report_external_id`, `target_external_id`, `target_author_external_id`, `target_subject_external_id`) are plain `UUID` columns paired with text snapshots (`target_title_snapshot`, `target_body_snapshot`, `moderator_username_snapshot`, `target_author_username_snapshot`, `target_subject_name_snapshot`, `report_reason_snapshot`, `report_details_snapshot`).
   - **Why zero FKs:** Deleting a user, report, or purging a subject never fires an internal `ON DELETE SET NULL` update against `moderation_audit_logs` that would collide with the immutability trigger!
   - **Immutability Trigger (`trg_moderation_audit_logs_immutable`):** `BEFORE UPDATE OR DELETE` always raises SQLSTATE `42501`.
   - **Purge Counts Check Constraint (`chk_mod_audit_purge_counts`):** Guarded `CASE` validating all 4 non-negative integer JSONB keys (`deletedPostsCount`, `deletedCommentsCount`, `deletedLikesCount` from `discussion_post_likes`, `deletedReportsCount`) exclusively for `action = 'PURGE_SUBJECT'`, and `IS NULL` otherwise.

---

## 2. Indexes & Query Rationale (`0010`)

- **Refined Feed Partial Indexes (`discussion_posts`):** Drop `0007` feed indexes and recreate with `AND moderation_status = 'ACTIVE'` (`idx_posts_general_feed`, `idx_posts_subject_feed`, `idx_posts_author_feed`) so student feeds skip hidden/removed posts directly in index predicates.
- **Refined Comment Indexes (`discussion_comments`):** Keep `idx_comments_post_top_level` / `idx_comments_parent_replies` + partial `idx_comments_active_author (author_id, created_at DESC, id DESC) WHERE deleted_at IS NULL AND moderation_status = 'ACTIVE'`.
- **Report Queue Indexes (`content_reports`):**
  - `idx_reports_status_created (status, created_at DESC, id DESC)` — filtered queue cursor pagination (`PENDING` / `UNDER_REVIEW`).
  - `idx_reports_all_created (created_at DESC, id DESC)` — unfiltered queue + date-range cursor pagination.
  - `idx_reports_target_type_created (target_type, created_at DESC, id DESC)` — content-type queue filters.
  - `idx_reports_post (post_id) WHERE post_id IS NOT NULL` & `idx_reports_comment (comment_id) WHERE comment_id IS NOT NULL` — atomic resolution of open sibling reports on content hide/remove.
- **Audit Indexes (`moderation_audit_logs`):** `idx_mod_audit_created (created_at DESC, id DESC)`, `idx_mod_audit_target (target_type, target_external_id, created_at DESC)`, `idx_mod_audit_post`, `idx_mod_audit_report`.
