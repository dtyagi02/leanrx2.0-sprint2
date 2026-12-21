# LearnX Social System — PostgreSQL Database Design

**Existing Schema Verified:** Migrations `0001_initial_infrastructure.sql` through `0005_quiz_immutability_and_delete_hardening.sql`.  
**Next Available Migration Number:** `0006` (sequence `0006`–`0010`).

---

## 1. Entity Relationship Diagram

```mermaid
erDiagram
  users {
    uuid id PK
    varchar legacy_mongo_id UK
    varchar username UK
    varchar name
    varchar bio "Added in 0006 (default '')"
    user_role role
    boolean blocked
  }

  subjects {
    uuid id PK
    varchar legacy_mongo_id UK
    varchar name UK
    difficulty_level difficulty
    boolean is_archived "Added in 0007 (default FALSE)"
    timestamptz archived_at "Added in 0007 (NULL)"
  }

  enrollments {
    uuid id PK
    uuid student_id FK
    uuid subject_id FK
    enrollment_status status "ENROLLED | IN_PROGRESS | COMPLETED"
  }

  student_follows {
    uuid follower_id PK,FK
    uuid following_id PK,FK
    timestamptz created_at
  }

  discussion_posts {
    uuid id PK
    uuid author_id FK "ON DELETE SET NULL"
    discussion_scope scope "GENERAL | SUBJECT"
    uuid subject_id FK "ON DELETE RESTRICT"
    varchar title
    varchar body
    timestamptz deleted_at
    uuid deleted_by FK "ON DELETE SET NULL"
    content_moderation_status moderation_status "Added in 0010"
    uuid moderated_by FK "Added in 0010 (ON DELETE SET NULL)"
    timestamptz moderated_at "Added in 0010"
    varchar moderation_reason "Added in 0010"
    timestamptz created_at
    timestamptz updated_at
  }

  discussion_comments {
    uuid id PK
    uuid post_id FK "ON DELETE CASCADE (purge only)"
    uuid parent_comment_id FK "1-level reply enforced"
    uuid author_id FK "ON DELETE SET NULL"
    varchar body
    timestamptz deleted_at
    uuid deleted_by FK "ON DELETE SET NULL"
    content_moderation_status moderation_status "Added in 0010"
    uuid moderated_by FK "Added in 0010"
    timestamptz moderated_at "Added in 0010"
    varchar moderation_reason "Added in 0010"
    timestamptz created_at
    timestamptz updated_at
  }

  discussion_post_likes {
    uuid post_id PK,FK
    uuid user_id PK,FK
    timestamptz created_at
  }

  content_reports {
    uuid id PK
    report_target_type target_type "POST | COMMENT"
    uuid post_id FK "ON DELETE CASCADE (purge only)"
    uuid comment_id FK "ON DELETE CASCADE (purge only)"
    uuid reporter_id FK "ON DELETE SET NULL"
    report_reason reason
    varchar details
    report_status status
    uuid reviewed_by FK "ON DELETE SET NULL"
    timestamptz reviewed_at
    varchar resolution_note
    timestamptz created_at
    timestamptz updated_at
  }

  moderation_audit_logs {
    uuid id PK
    uuid moderator_external_id "Non-FK retained UUID"
    varchar moderator_username_snapshot
    moderation_action action
    varchar target_type "POST | COMMENT | SUBJECT"
    uuid post_external_id "Non-FK retained UUID"
    uuid comment_external_id "Non-FK retained UUID"
    uuid report_external_id "Non-FK retained UUID"
    uuid target_external_id "Non-FK retained UUID"
    uuid target_author_external_id "Non-FK retained UUID"
    varchar target_author_username_snapshot
    uuid target_subject_external_id "Non-FK retained UUID"
    varchar target_subject_name_snapshot
    varchar target_title_snapshot
    varchar target_body_snapshot
    varchar report_reason_snapshot
    varchar report_details_snapshot
    jsonb purge_counts "PURGE_SUBJECT deletion counts"
    varchar reason
    varchar previous_state
    varchar new_state
    timestamptz created_at
  }

  users ||--o{ enrollments : "enrolls"
  subjects ||--o{ enrollments : "has"
  users ||--o{ student_follows : "follower"
  users ||--o{ student_follows : "following"
  users ||--o{ discussion_posts : "authors"
  subjects ||--o{ discussion_posts : "scopes (ON DELETE RESTRICT)"
  discussion_posts ||--o{ discussion_comments : "contains"
  discussion_comments ||--o{ discussion_comments : "replies (max depth 1)"
  discussion_posts ||--o{ discussion_post_likes : "liked by"
  users ||--o{ discussion_post_likes : "likes"
  discussion_posts ||--o{ content_reports : "reported"
  discussion_comments ||--o{ content_reports : "reported"
  users ||--o{ content_reports : "reports / reviews"
```

---

## 2. Table Definitions, Constraints & Behaviors

### 2.1 Existing Table Extension: `users` (Migration `0006`)
Reuse `users` instead of creating a duplicate profile table:

| Column | Type | Nullability | Default | Constraints |
|---|---|---|---|---|
| `bio` | `VARCHAR(300)` | `NOT NULL` | `''` | `CONSTRAINT chk_users_bio_length CHECK (char_length(bio) <= 300)` |

- **Immutable Username:** `username` (`VARCHAR(30)`, `uq_users_username_ci`) is never editable via profile endpoints.
- **Keyset Search Index (`0006`):**
  ```sql
  CREATE INDEX idx_users_active_students_search_keyset
    ON users (LOWER(username), id)
    WHERE role = 'STUDENT' AND blocked = FALSE;
  ```
  Supports deterministic ascending keyset pagination `(LOWER(username), id) > ($1, $2)` for student discovery while skipping `ADMIN` and `blocked = TRUE` rows.

---

### 2.2 `student_follows` (Migration `0006`)

| Column | Type | Nullability | Default | References / Notes |
|---|---|---|---|---|
| `follower_id` | `UUID` | `NOT NULL` | — | `REFERENCES users(id) ON DELETE CASCADE` |
| `following_id` | `UUID` | `NOT NULL` | — | `REFERENCES users(id) ON DELETE CASCADE` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Follow timestamp |

- **Primary Key:** `PRIMARY KEY (follower_id, following_id)` (prevents duplicate follows).
- **Check Constraints:** `CONSTRAINT chk_student_follows_no_self_follow CHECK (follower_id <> following_id)`.
- **Indexes:**
  - PK `(follower_id, following_id)` — O(log n) `isFollowing` check + `ON CONFLICT DO NOTHING` deduplication.
  - `idx_student_follows_follower_created (follower_id, created_at DESC, following_id DESC)` — deterministic cursor pagination for "Following" list and `followingCount`.
  - `idx_student_follows_following_created (following_id, created_at DESC, follower_id DESC)` — deterministic cursor pagination for "Followers" list and `followersCount`.
- **Delete / Update:** Edges are never updated; unfollow runs `DELETE`. Service validates both accounts are `role = 'STUDENT'` and `blocked = FALSE`.

---

### 2.3 Existing Table Extension: `subjects` (Migration `0007`)
To preserve subject discussions instead of cascade-deleting them when a course is retired:

| Column | Type | Nullability | Default | Constraints |
|---|---|---|---|---|
| `is_archived` | `BOOLEAN` | `NOT NULL` | `FALSE` | Course archival flag |
| `archived_at` | `TIMESTAMPTZ` | `NULL` | `NULL` | `CONSTRAINT chk_subjects_archive_consistency CHECK ((is_archived = FALSE AND archived_at IS NULL) OR (is_archived = TRUE AND archived_at IS NOT NULL))` |

- **Partial Catalog Index (`0007`):** `CREATE INDEX idx_subjects_active_difficulty ON subjects (difficulty, created_at DESC) WHERE is_archived = FALSE;`

---

### 2.4 `discussion_posts` (Migration `0007`, moderation columns added in `0010`)

- **Custom Enum (`0007`):** `CREATE TYPE discussion_scope AS ENUM ('GENERAL', 'SUBJECT');`

| Column | Type | Nullability | Default | References / Notes |
|---|---|---|---|---|
| `id` | `UUID` | `NOT NULL` | `gen_random_uuid()` | `PRIMARY KEY` |
| `author_id` | `UUID` | `NULL` | — | `REFERENCES users(id) ON DELETE SET NULL` |
| `scope` | `discussion_scope` | `NOT NULL` | — | `'GENERAL'` \| `'SUBJECT'` |
| `subject_id` | `UUID` | `NULL` | — | `REFERENCES subjects(id) ON DELETE RESTRICT` *(protects discussion history)* |
| `title` | `VARCHAR(180)` | `NOT NULL` | — | Trimmed non-empty |
| `body` | `VARCHAR(4000)` | `NOT NULL` | — | Trimmed non-empty plain text |
| `deleted_at` | `TIMESTAMPTZ` | `NULL` | `NULL` | Soft delete timestamp |
| `deleted_by` | `UUID` | `NULL` | `NULL` | `REFERENCES users(id) ON DELETE SET NULL` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Creation timestamp |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | `trg_discussion_posts_set_updated_at` (`set_updated_at()`) |

**Added in `0010_social_content_reports_and_moderation.sql`:**
- `moderation_status content_moderation_status NOT NULL DEFAULT 'ACTIVE'` (`'ACTIVE' | 'HIDDEN' | 'REMOVED'`)
- `moderated_by UUID NULL REFERENCES users(id) ON DELETE SET NULL`
- `moderated_at TIMESTAMPTZ NULL`
- `moderation_reason VARCHAR(500) NOT NULL DEFAULT ''`

**Constraints on `discussion_posts`:**
- `chk_posts_scope_subject`: `(scope = 'GENERAL' AND subject_id IS NULL) OR (scope = 'SUBJECT' AND subject_id IS NOT NULL)`
- `chk_posts_title_non_empty`: `char_length(btrim(title)) BETWEEN 1 AND 180`
- `chk_posts_body_non_empty`: `char_length(btrim(body)) BETWEEN 1 AND 4000`
- `chk_posts_soft_delete_consistency`: `(deleted_at IS NULL AND deleted_by IS NULL) OR deleted_at IS NOT NULL`

**Foreign-Key Deletion Consistency (`subjects` -> `discussion_posts`):**
- `subject_id` uses **`ON DELETE RESTRICT`** (not `ON DELETE CASCADE` and not `ON DELETE SET NULL`).
- Normal retirement of a subject with discussions uses `PATCH /api/admin/subjects/:subjectId/archive` (`is_archived = TRUE`), preserving 100% of posts, comments, likes, reports, and moderation logs.
- Existing `DELETE /api/subjects/:id` works identically when zero `discussion_posts` reference that `subject_id`; otherwise PostgreSQL rejects deletion (`23503`) and the service returns `409 Conflict` directing the Admin to archive the subject instead.
- **Exceptional Permanent Subject Purge (Social Phase 7):** Only when explicitly invoked via a restricted Admin compliance workflow (`POST /api/admin/subjects/:subjectId/purge` with exact subject name confirmation and mandatory reason), a single `withPgTransaction()` operation:
  1. Computes exact counts of subject-scoped `discussion_posts`, `discussion_comments`, `discussion_post_likes`, and `content_reports` before deletion,
  2. Appends an immutable `PURGE_SUBJECT` record in `moderation_audit_logs` capturing `target_subject_external_id`, `target_subject_name_snapshot`, `moderator_external_id`, `moderator_username_snapshot`, and `purge_counts` JSONB (`deletedPostsCount`, `deletedCommentsCount`, `deletedLikesCount`, `deletedReportsCount`),
  3. Deletes `content_reports` / `discussion_post_likes` / `discussion_comments` / `discussion_posts` scoped to that `subject_id` (because `moderation_audit_logs` holds **zero foreign-key constraints**, deleting posts, comments, reports, or users never triggers an `ON DELETE SET NULL` update against `moderation_audit_logs` and never collides with `trg_moderation_audit_logs_immutable`),
  4. Deletes the `subjects` row (triggering existing LMS `ON DELETE CASCADE` on topics/questions/resources/enrollments/progress/quiz attempts).

**Indexes on `discussion_posts`:**
- `idx_posts_general_feed (created_at DESC, id DESC) WHERE scope = 'GENERAL' AND deleted_at IS NULL` *(refined in `0010` with `AND moderation_status = 'ACTIVE'`)*
- `idx_posts_subject_feed (subject_id, created_at DESC, id DESC) WHERE scope = 'SUBJECT' AND deleted_at IS NULL` *(refined in `0010` with `AND moderation_status = 'ACTIVE'`)*
- `idx_posts_author_feed (author_id, created_at DESC, id DESC) WHERE deleted_at IS NULL` *(refined in `0010` with `AND moderation_status = 'ACTIVE'`)*
- `idx_posts_moderation_state (moderation_status, updated_at DESC, id DESC) WHERE moderation_status <> 'ACTIVE'` *(added in `0010`)*

---

### 2.5 `discussion_comments` (Migration `0008_social_comments_and_replies.sql`, moderation columns added in `0010`)

| Column | Type | Nullability | Default | References / Notes |
|---|---|---|---|---|
| `id` | `UUID` | `NOT NULL` | `gen_random_uuid()` | `PRIMARY KEY` |
| `post_id` | `UUID` | `NOT NULL` | — | `REFERENCES discussion_posts(id) ON DELETE CASCADE` *(reached only via exceptional purge)* |
| `parent_comment_id` | `UUID` | `NULL` | `NULL` | Top-level (`NULL`) or 1-level reply |
| `author_id` | `UUID` | `NULL` | — | `REFERENCES users(id) ON DELETE SET NULL` |
| `body` | `VARCHAR(2000)` | `NOT NULL` | — | Trimmed non-empty |
| `deleted_at` | `TIMESTAMPTZ` | `NULL` | `NULL` | Soft delete marker |
| `deleted_by` | `UUID` | `NULL` | `NULL` | `REFERENCES users(id) ON DELETE SET NULL` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Creation timestamp |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | `trg_discussion_comments_set_updated_at` |

**Added in `0010`:** `moderation_status`, `moderated_by`, `moderated_at`, `moderation_reason`.

**Constraints & Depth Trigger:**
- `uq_comments_id_post UNIQUE (id, post_id)`
- `fk_comments_parent_same_post FOREIGN KEY (parent_comment_id, post_id) REFERENCES discussion_comments(id, post_id) ON DELETE CASCADE`
- `chk_comments_not_self_parent CHECK (parent_comment_id IS NULL OR parent_comment_id <> id)`
- `chk_comments_body_non_empty CHECK (char_length(btrim(body)) BETWEEN 1 AND 2000)`
- **Trigger (`trg_comments_enforce_single_reply_depth`, `BEFORE INSERT OR UPDATE`):**
  - Blocks changing `post_id` or `parent_comment_id`.
  - When `NEW.parent_comment_id IS NOT NULL`, verifies parent's `parent_comment_id IS NULL`; otherwise raises SQLSTATE `23514` (`"Nested replies deeper than one level are not permitted"`).

**Indexes on `discussion_comments`:**
- `idx_comments_post_top_level (post_id, created_at ASC, id ASC) WHERE parent_comment_id IS NULL`
- `idx_comments_parent_replies (parent_comment_id, created_at ASC, id ASC) WHERE parent_comment_id IS NOT NULL`
- `idx_comments_author_created (author_id, created_at DESC, id DESC) WHERE deleted_at IS NULL`

---

### 2.6 `discussion_post_likes` (Migration `0009`)

| Column | Type | Nullability | Default | References / Notes |
|---|---|---|---|---|
| `post_id` | `UUID` | `NOT NULL` | — | `REFERENCES discussion_posts(id) ON DELETE CASCADE` *(reached only via exceptional purge)* |
| `user_id` | `UUID` | `NOT NULL` | — | `REFERENCES users(id) ON DELETE CASCADE` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Like timestamp |

- **Primary Key:** `CONSTRAINT pk_discussion_post_likes PRIMARY KEY (post_id, user_id)`.
- **Index:** `idx_discussion_post_likes_user_post (user_id, post_id, created_at DESC)`.

---

### 2.7 `content_reports` & Immutable `moderation_audit_logs` (Migration `0010`)

- **Custom Enums (`0010`):**
  - `content_moderation_status`: `'ACTIVE'`, `'HIDDEN'`, `'REMOVED'`
  - `report_target_type`: `'POST'`, `'COMMENT'`
  - `audit_target_type`: `'POST'`, `'COMMENT'`, `'SUBJECT'`
  - `report_reason`: `'SPAM'`, `'HARASSMENT'`, `'HATE_SPEECH'`, `'MISINFORMATION'`, `'OFF_TOPIC'`, `'INAPPROPRIATE_CONTENT'`, `'OTHER'`
  - `report_status`: `'PENDING'`, `'UNDER_REVIEW'`, `'RESOLVED_ACTION_TAKEN'`, `'DISMISSED'`
  - `moderation_action`: `'HIDE_CONTENT'`, `'RESTORE_CONTENT'`, `'REMOVE_CONTENT'`, `'MARK_UNDER_REVIEW'`, `'DISMISS_REPORT'`, `'PURGE_SUBJECT'`

**`content_reports`:**
- Columns: `id` (`UUID PK`), `target_type` (`report_target_type`), `post_id` (`REFERENCES discussion_posts(id) ON DELETE CASCADE`), `comment_id` (`REFERENCES discussion_comments(id) ON DELETE CASCADE`), `reporter_id` (`UUID NULL REFERENCES users(id) ON DELETE SET NULL` — retains report if reporter account is deleted), `reason`, `details` (`VARCHAR(1000)`), `status` (`DEFAULT 'PENDING'`), `reviewed_by` (`REFERENCES users(id) ON DELETE SET NULL`), `reviewed_at`, `resolution_note` (`VARCHAR(1000)`), `created_at`, `updated_at`.
- Constraints:
  - `chk_reports_target_xor`: `(target_type = 'POST' AND post_id IS NOT NULL AND comment_id IS NULL) OR (target_type = 'COMMENT' AND comment_id IS NOT NULL AND post_id IS NULL)`
  - Partial unique indexes preventing duplicate open reports per reporter:
    - `uq_reports_open_post_reporter (reporter_id, post_id) WHERE target_type = 'POST' AND reporter_id IS NOT NULL AND status IN ('PENDING', 'UNDER_REVIEW')`
    - `uq_reports_open_comment_reporter (reporter_id, comment_id) WHERE target_type = 'COMMENT' AND reporter_id IS NOT NULL AND status IN ('PENDING', 'UNDER_REVIEW')`
- Indexes:
  - `idx_reports_status_created (status, created_at DESC, id DESC)` — deterministic queue pagination.
  - `idx_reports_all_created (created_at DESC, id DESC)` — unfiltered moderation queue pagination.
  - `idx_reports_post (post_id) WHERE post_id IS NOT NULL`, `idx_reports_comment (comment_id) WHERE comment_id IS NOT NULL`.

**`moderation_audit_logs` (Append-Only, Zero-FK & Immutable):**

`moderation_audit_logs` intentionally declares **no foreign-key constraints** to `users`, `subjects`, `discussion_posts`, `discussion_comments`, or `content_reports`. All entity identifiers are stored as plain `UUID` columns paired with text snapshots. Deleting referenced users, posts, comments, reports, or subjects never triggers `ON DELETE SET NULL` updates on `moderation_audit_logs`, preserving full immutability without blocking purge or account-cleanup transactions.

| Column | Type | Nullability | Default | Purpose / Retention Strategy |
|---|---|---|---|---|
| `id` | `UUID` | `NOT NULL` | `gen_random_uuid()` | `PRIMARY KEY` |
| `moderator_external_id` | `UUID` | `NULL` | `NULL` | Plain UUID (`users.id`) of acting Admin (no FK) |
| `moderator_username_snapshot` | `VARCHAR(30)` | `NOT NULL` | `''` | Preserved even if moderator account is deleted |
| `action` | `moderation_action` | `NOT NULL` | — | Action performed |
| `target_type` | `audit_target_type` | `NOT NULL` | — | `'POST' \| 'COMMENT' \| 'SUBJECT'` |
| `post_external_id` | `UUID` | `NULL` | `NULL` | Plain UUID (`discussion_posts.id`) for post/comment actions (no FK) |
| `comment_external_id` | `UUID` | `NULL` | `NULL` | Plain UUID (`discussion_comments.id`) for comment actions (no FK) |
| `report_external_id` | `UUID` | `NULL` | `NULL` | Plain UUID (`content_reports.id`) when triggered via report review (no FK) |
| `target_external_id` | `UUID` | `NOT NULL` | — | Plain UUID of primary target (`post.id` / `comment.id` / `subject.id`) |
| `target_author_external_id` | `UUID` | `NULL` | `NULL` | Plain UUID (`users.id`) of original content author (no FK) |
| `target_author_username_snapshot` | `VARCHAR(30)` | `NOT NULL` | `''` | Preserved original author username |
| `target_subject_external_id` | `UUID` | `NULL` | `NULL` | Plain UUID (`subjects.id`) for `SUBJECT` content or `PURGE_SUBJECT` (no FK) |
| `target_subject_name_snapshot` | `VARCHAR(150)` | `NOT NULL` | `''` | Preserved subject name |
| `target_title_snapshot` | `VARCHAR(180)` | `NULL` | `NULL` | Preserved post title when `target_type = 'POST'` |
| `target_body_snapshot` | `VARCHAR(4000)` | `NOT NULL` | `''` | Preserved post/comment text snapshot at time of moderation |
| `report_reason_snapshot` | `VARCHAR(40)` | `NULL` | `NULL` | Preserved `content_reports.reason` when moderating a report |
| `report_details_snapshot` | `VARCHAR(1000)` | `NULL` | `NULL` | Preserved `content_reports.details` when moderating a report |
| `purge_counts` | `JSONB` | `NULL` | `NULL` | For `PURGE_SUBJECT` only: `{ deletedPostsCount, deletedCommentsCount, deletedLikesCount, deletedReportsCount }` |
| `reason` | `VARCHAR(1000)` | `NOT NULL` | `''` | Mandatory moderator reason / resolution note |
| `previous_state` | `VARCHAR(40)` | `NOT NULL` | — | Prior moderation/report/subject state |
| `new_state` | `VARCHAR(40)` | `NOT NULL` | — | Resulting moderation/report/subject state |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Immutable creation timestamp |

- **Constraints & Database-Level Immutability Enforcement (`0010`):**
  1. **Purge Counts Check Constraint (Guarded PostgreSQL-Safe Expression):**
     Uses guarded `CASE` expressions so malformed JSON values (`string`, `boolean`, `null`, `array`) return `FALSE` cleanly without triggering unsafe numeric casts, and non-`PURGE_SUBJECT` rows require SQL `NULL`:
     ```sql
     CONSTRAINT chk_mod_audit_purge_counts CHECK (
       CASE
         WHEN action = 'PURGE_SUBJECT' THEN (
           purge_counts IS NOT NULL
           AND jsonb_typeof(purge_counts) = 'object'
           AND purge_counts ?& ARRAY[
             'deletedPostsCount',
             'deletedCommentsCount',
             'deletedLikesCount',
             'deletedReportsCount'
           ]
           AND CASE
             WHEN jsonb_typeof(purge_counts -> 'deletedPostsCount') = 'number'
               THEN (purge_counts -> 'deletedPostsCount')::numeric >= 0
                AND (purge_counts -> 'deletedPostsCount')::numeric = trunc((purge_counts -> 'deletedPostsCount')::numeric)
             ELSE FALSE
           END
           AND CASE
             WHEN jsonb_typeof(purge_counts -> 'deletedCommentsCount') = 'number'
               THEN (purge_counts -> 'deletedCommentsCount')::numeric >= 0
                AND (purge_counts -> 'deletedCommentsCount')::numeric = trunc((purge_counts -> 'deletedCommentsCount')::numeric)
             ELSE FALSE
           END
           AND CASE
             WHEN jsonb_typeof(purge_counts -> 'deletedLikesCount') = 'number'
               THEN (purge_counts -> 'deletedLikesCount')::numeric >= 0
                AND (purge_counts -> 'deletedLikesCount')::numeric = trunc((purge_counts -> 'deletedLikesCount')::numeric)
             ELSE FALSE
           END
           AND CASE
             WHEN jsonb_typeof(purge_counts -> 'deletedReportsCount') = 'number'
               THEN (purge_counts -> 'deletedReportsCount')::numeric >= 0
                AND (purge_counts -> 'deletedReportsCount')::numeric = trunc((purge_counts -> 'deletedReportsCount')::numeric)
             ELSE FALSE
           END
         )
         ELSE purge_counts IS NULL
       END
     )
     ```
  2. **Immutability Trigger (`trg_moderation_audit_logs_immutable`):**
     ```sql
     CREATE OR REPLACE FUNCTION prevent_moderation_audit_mutation()
     RETURNS TRIGGER AS $$
     BEGIN
       RAISE EXCEPTION 'moderation_audit_logs rows are immutable and append-only'
         USING ERRCODE = '42501';
     END;
     $$ LANGUAGE plpgsql;

     CREATE TRIGGER trg_moderation_audit_logs_immutable
       BEFORE UPDATE OR DELETE ON moderation_audit_logs
       FOR EACH ROW
       EXECUTE FUNCTION prevent_moderation_audit_mutation();
     ```
     Matches the Phase 4.1 (`0005`) quiz immutability trigger pattern so ordinary SQL `UPDATE` and `DELETE` fail at the database level.
  3. **Role Privilege Boundary:** In production/staging DB setups, grant the runtime DB role (`learnx_app`) strictly `SELECT, INSERT` on `moderation_audit_logs` (no `UPDATE`, `DELETE`, or `TRUNCATE`).
  4. **Atomic Commits:** Every moderation change (`discussion_posts`, `discussion_comments`, `content_reports`, `subjects` purge) executes together with its `INSERT INTO moderation_audit_logs` inside the same `withPgTransaction()` block.
- **Indexes on `moderation_audit_logs`:**
  - `idx_mod_audit_created (created_at DESC, id DESC)`
  - `idx_mod_audit_target (target_type, target_external_id, created_at DESC)`
  - `idx_mod_audit_post (post_external_id, created_at DESC) WHERE post_external_id IS NOT NULL`
  - `idx_mod_audit_report (report_external_id, created_at DESC) WHERE report_external_id IS NOT NULL`

---

## 3. Soft Deletion, Archival & Visibility Rules

| State | Student Feed / Search | Direct Student Read / Write | Thread & Audit Preservation |
|---|---|---|---|
| `subjects.is_archived = TRUE` | Hidden from public LMS catalog; existing `SUBJECT` posts remain visible to enrolled students in feeds/history | Enrolled students (`ENROLLED`/`IN_PROGRESS`/`COMPLETED`) get `200` on `GET`; new posts/comments/likes/edits return `409 Conflict` *(archived subjects still allow `POST /api/social/reports`)*; unenrolled get `403` | Zero history lost; enrollments & discussions preserved intact |
| `deleted_at IS NOT NULL` on Post | Excluded from all student feeds & counts | `404 Post not found` *(after enrollment check when `scope = 'SUBJECT'`)* | Child comments & audit history preserved in DB |
| `moderation_status = 'HIDDEN'` on Post | Excluded from all student feeds & search | `404` for students *(after enrollment check)*; Admin sees `[HIDDEN]` and can Restore or Remove | Reversible without data loss |
| `moderation_status = 'REMOVED'` on Post | Excluded from all student feeds & search | `404` for students *(after enrollment check)*; Admin audit retains full snapshots; terminal state (`409` on restore) | Audit trail & target snapshots retained |
| `deleted_at IS NOT NULL` or `'HIDDEN'`/`'REMOVED'` on top-level Comment **with active replies** | N/A | Returned in `GET .../comments` as sanitized placeholder (`isDeleted: true`, `body: "[deleted]"`, `author: null`, `canReply: false`); direct `PATCH`/`DELETE`/`reply` rejected (`404`/`400`) | Reply children stay anchored without exposing deleted/moderated text |
| `deleted_at IS NOT NULL` or `'HIDDEN'`/`'REMOVED'` on reply or childless Comment | N/A | Omitted from student `GET .../comments` response | Admin moderation still sees original text + snapshots |

---

## 4. Migration Sequence (`0006`–`0010`)

| Migration | Target Phase | Schema Objects | Dependencies |
|---|---|---|---|
| `0006_social_profiles_and_follows.sql` | Social Phase 2 | `users.bio`, `idx_users_active_students_search_keyset`, `student_follows` + indexes | `0002` |
| `0007_social_discussion_posts.sql` | Social Phase 3 | `subjects.is_archived` & `archived_at` + partial catalog index, `discussion_scope`, `discussion_posts` (`ON DELETE RESTRICT` on `subject_id`), partial feed indexes, `set_updated_at` trigger | `0002`, `0003` |
| `0008_social_comments_and_replies.sql` | Social Phase 4 | `discussion_comments`, `fk_comments_parent_same_post`, `trg_comments_enforce_single_reply_depth` trigger, `trg_discussion_comments_set_updated_at`, indexes | `0007` |
| `0009_social_post_likes.sql` | Social Phase 5 | `discussion_post_likes` + user-post index | `0002`, `0007` |
| `0010_social_content_reports_and_moderation.sql` | Social Phase 7 | See [`SOCIAL_MODERATION_DATABASE_DESIGN.md`](./SOCIAL_MODERATION_DATABASE_DESIGN.md) (`users.can_moderate_social`, moderation enums, `ALTER discussion_posts/comments` moderation columns + triggers, `content_reports`, zero-FK immutable `moderation_audit_logs`, updated partial feed indexes) | `0006`–`0009` |
