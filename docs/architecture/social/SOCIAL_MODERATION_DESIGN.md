# LearnX Social Development — Phase 7 Moderation & Content Governance Architecture

**Status:** Phase 7 Complete (P7.1–P7.4 Implemented, Integrated & Hardened)  
**Verified Baseline:** Migration `0010_social_content_reports_and_moderation.sql`, `social-moderation` backend module, visibility enforcement across Phase 2–6 APIs + GraphQL, Student/Admin MFE moderation workflows (P7.3), and Phase 7.4 security/concurrency hardening (`26` backend test files / `144` tests, `27` frontend test files / `152` tests).

Every section clearly distinguishes **Existing Implemented Behavior**, **Proposed Phase 7 Behavior**, and **Deferred Future Functionality**.

---

## 1. Repository Audit Findings & Existing Implementation Gaps

### Existing Implemented Behavior (`0001`–`0009`)
- **Identity & Roles:** `users` (`0002`, `0006`) defines `user_role ENUM ('STUDENT', 'ADMIN')` with `blocked BOOLEAN` and `token_version INTEGER`. `requireAuth` (`authMiddleware.js`) checks PostgreSQL on every request, returning `403` and clearing cookies when `blocked = true`. `ADMIN` is blocked from all `/api/social/*` routes (`403`), and `/api/admin/*` routes enforce `requireRole(ROLES.ADMIN)`.
- **Posts & Likes:** `discussion_posts` (`0007`) uses `deleted_at` / `deleted_by` for author soft-delete and `subjects.id REFERENCES ... ON DELETE RESTRICT`. `discussion_post_likes` (`0009`) uses composite PK `(post_id, user_id)` with `ON DELETE CASCADE`.
- **Comments & 1-Level Replies:** `discussion_comments` (`0008`) uses `fk_comments_parent_same_post` and `trg_comments_enforce_single_reply_depth` (`23514`) to guarantee depth `<= 1`. Deleted top-level parents with active replies render sanitized placeholder `[deleted]` (`author: null`, `canReply: false`, `isDeleted: true`), while deleted childless comments and replies are omitted.
- **Admin MFE (`learnx-mfe/apps/admin`):** Has `OverviewPage`, `SubjectsPage` (with `Archive` / `Unarchive` + 409 fallback via `Modal.jsx`), `StudentsPage` / `StudentDetailPage` (`block`/`unblock`), and `ReportsPage` (curriculum analytics — **unrelated to content reports**).

### Existing Gaps Preventing Phase 7 Today
1. **No Moderation Columns:** `discussion_posts` and `discussion_comments` only track `deleted_at`/`deleted_by`; there is no `moderation_status`, `moderated_by`, `moderated_at`, or `moderation_reason`.
2. **No Reporting or Audit Schema:** Neither `content_reports` nor `moderation_audit_logs` exists; LearnX currently has zero admin audit history.
3. **No Granular Moderator Capability:** `users` only has `STUDENT | ADMIN` without a `MODERATOR` role or moderation capability flag (`can_moderate_social`), meaning granting moderation automatically to every `ADMIN` requires an explicit architectural decision before implementation.
4. **Draft Table Name Mismatch:** Early Phase 1.1 docs referenced `post_likes`, whereas Phase 5 implemented `discussion_post_likes` (`0009`). Phase 7 purge logic and documentation must reference `discussion_post_likes`.
5. **Exceptional Subject Purge Not Implemented:** `DELETE /api/subjects/:id` correctly throws `409 Conflict` when discussions exist (`23503`), and there is no exceptional purge endpoint yet.

---

## 2. Proposed Phase 7 Functional Architecture

### A. Content Reporting (`POST /api/social/reports`) — **Proposed Phase 7**
- **Targets Supported:**
  - `POST` (`discussion_posts.id` UUID)
  - `COMMENT` (`discussion_comments.id` UUID — covers both top-level comments and 1-level replies stored in `discussion_comments`)
- **Reason Taxonomy (`report_reason` enum):** `SPAM`, `HARASSMENT`, `HATE_SPEECH`, `MISINFORMATION`, `OFF_TOPIC`, `INAPPROPRIATE_CONTENT`, `OTHER`.
- **Optional Details:** `details` (`VARCHAR(1000)`, trimmed plain text, optional; validated required only when `reason === 'OTHER'` optional/recommended UX rule).
- **Reporting Restrictions & Abuse Prevention:**
  - Authenticated, non-blocked `STUDENT` only (`401`/`403`). Admins cannot submit student reports through `/api/social/reports`.
  - **Self-reporting denied:** If `target.author_id === req.user.pgId` → `400 You cannot report your own content` (authors should use `DELETE`).
  - **Enrollment privacy preserved:** For `SUBJECT`-scoped targets, eligible enrollment (`ENROLLED`, `IN_PROGRESS`, `COMPLETED`) is verified **before** checking soft-delete or moderation state (`403` for unenrolled).
  - **Deleted / hidden / removed targets:** Cannot be reported (`404`).
  - **Archived subjects:** Eligible enrolled students **can** still report active historical posts/comments (`201`).
  - **Duplicate & Post-Resolution Rules:** Partial unique index (`uq_reports_open_post_reporter` / `uq_reports_open_comment_reporter`) blocks duplicate **open** (`PENDING`, `UNDER_REVIEW`) reports from the same student with `409 Conflict`. Once a prior report is closed (`DISMISSED` or `RESOLVED_ACTION_TAKEN`) and if the content remains or is restored as `ACTIVE`, the student may submit a new report (`201`).
  - **Rate Limiting:** Protected by `socialWriteLimiter` (`60` writes / `15 min` in dev/prod; `1000` in test).
  - **No Auto-Hide:** Submitting reports **never** changes `moderation_status` automatically; content stays `ACTIVE` until an authorized moderator acts.

### B. Moderation Status Lifecycle — **Proposed Phase 7**

```mermaid
stateDiagram-v2
  [*] --> ACTIVE : Created
  ACTIVE --> HIDDEN : HIDE_CONTENT (reason required)
  HIDDEN --> ACTIVE : RESTORE_CONTENT (reason required)
  ACTIVE --> REMOVED : REMOVE_CONTENT (reason required, terminal)
  HIDDEN --> REMOVED : REMOVE_CONTENT (reason required, terminal)
```

| Semantics | Owner Soft-Delete (`deleted_at`) | Moderator Hide (`HIDDEN`) | Moderator Remove (`REMOVED`) | DB Purge (`POST .../purge`) |
|---|---|---|---|---|
| **Actor** | Post/Comment Author (`STUDENT`) | Authorized Moderator | Authorized Moderator | Authorized Admin / Compliance |
| **Trigger Column** | `deleted_at = NOW(), deleted_by` | `moderation_status = 'HIDDEN'` | `moderation_status = 'REMOVED'` | Physical `DELETE` of subject + social rows |
| **Reversible?** | No (user flow) | **Yes** (`RESTORE_CONTENT` with mandatory reason -> `ACTIVE`) | **No** (terminal; `409` on restore, enforced by API + DB trigger) | **No** (irreversible; audit logs retained) |
| **Student Visibility** | `404` / top-level comment placeholder `[deleted]` if active replies exist | Excluded from feeds & counts; direct `404`; top-level parent with active replies becomes safe placeholder `[removed]` / `[deleted]` | Excluded from feeds & counts; direct `404`; top-level parent with active replies keeps anchor `[deleted]` | Subject and its posts/comments removed; `moderation_audit_logs` survives |
| **Admin Moderation View** | Preserved in DB for thread/audit context | Full text/metadata + `[HIDDEN]` badge shown to moderators | Full text/metadata snapshot shown to moderators | Audit log `PURGE_SUBJECT` + `purge_counts` JSONB retained |

### C. Moderation Actions & Concurrency Control — **Proposed Phase 7**
- **Actions:**
  - `MARK_UNDER_REVIEW`: Transitions report `PENDING -> UNDER_REVIEW` (idempotent if already `UNDER_REVIEW`).
  - `DISMISS_REPORT`: Closes open report (`PENDING`/`UNDER_REVIEW -> DISMISSED`, target unchanged). Fails with `409` if report already closed.
  - `HIDE_CONTENT`: Sets `moderation_status = 'HIDDEN'` (mandatory `reason`), resolves open reports if invoked from report review, appends `moderation_audit_logs`. Idempotent only if caller does not pass conflicting `expectedModerationStatus`; if `expectedModerationStatus` mismatches committed state → `409 Conflict` so two moderators never silently overwrite each other. Cannot hide already-`REMOVED` content (`409`).
  - `RESTORE_CONTENT`: Transitions `HIDDEN -> ACTIVE` (mandatory `reason`). Rejects `REMOVED` targets with `409 Permanently removed content cannot be restored` (and rejected at DB trigger level).
  - `REMOVE_CONTENT`: Transitions `ACTIVE | HIDDEN -> REMOVED` (mandatory `reason`). Terminal state.
  - `PURGE_SUBJECT`: Exceptional compliance deletion of a subject + social content after exact `confirmSubjectName` + mandatory `reason` verification.
- **Deadlock-Free Lock Ordering:**
  1. `subjects` (`FOR SHARE`, or `FOR UPDATE` during `PURGE_SUBJECT`)
  2. `discussion_posts` (`FOR UPDATE`)
  3. `discussion_comments` (`FOR UPDATE`, if target is comment)
  4. `content_reports` (`FOR UPDATE`, ordered by `id ASC` if resolving multiple open reports on the same target)

### D. Append-Only Audit Trail (`moderation_audit_logs`) — **Proposed Phase 7**
- Records moderator UUID & username snapshot, action, target type (`POST | COMMENT | SUBJECT`), target external UUIDs & text snapshots (`title`, `body`, author username, subject name, report reason/details), `previous_state`, `new_state`, `reason`, optional `purge_counts`, and `created_at`.
- **Zero-FK Historical Survival:** Declares **no PostgreSQL foreign-key constraints** to `users`, `subjects`, `discussion_posts`, `discussion_comments`, or `content_reports` so account deletion or subject purge never collides with the immutability trigger (`BEFORE UPDATE OR DELETE -> RAISE EXCEPTION ERRCODE '42501'`).
- **Strictly Internal:** Accessible only via `/api/admin/moderation/audit-logs`. Never returned on student endpoints.

### E. Impact on Feeds, Comments, Likes & Aggregate Counts
When `moderation_status IN ('HIDDEN', 'REMOVED')`:
1. **`GET /api/social/posts` (`general`, `following`, `subject`, `author`, `?q=`):** Exclude `moderation_status <> 'ACTIVE'` inside `page_posts` **before** `ORDER BY` and `LIMIT + 1`. Hidden/removed posts cannot affect `items`, `hasNextPage`, or `nextCursor`.
2. **`GET /api/social/profiles/:studentId` & `/me` (`postsCount`):** Exclude `dp.moderation_status <> 'ACTIVE'`, preventing inference of hidden/removed post counts.
3. **Post `likesCount`:** Post itself is hidden/removed (`404` for students); `PUT/DELETE /like` rejects hidden/removed posts with `404` after subject enrollment check (`403`).
4. **Post `commentsCount` & Replies (`GET /posts/:postId/comments`):**
   - `POST_SELECT.commentsCount` counts `dc.deleted_at IS NULL AND dc.moderation_status = 'ACTIVE'`.
   - `listRepliesByParentIds` filters `c.deleted_at IS NULL AND c.moderation_status = 'ACTIVE'`.
   - `listTopLevelCommentsByPost` keeps a top-level `HIDDEN` or `REMOVED` comment **only** when an active reply exists (`EXISTS (SELECT 1 FROM discussion_comments r WHERE r.parent_comment_id = c.id AND r.deleted_at IS NULL AND r.moderation_status = 'ACTIVE')`), and `toCommentResponse` sanitizes it identically (`author: null`, `body: '[deleted]'` or `'[removed]'`, `isDeleted: true`, `canReply: false`) without exposing original text! Childless moderated comments and moderated replies are completely omitted.

### F. Frontend Architecture (`learnx-mfe`) — **Proposed Phase 7**
- **Admin MFE (`apps/admin`):**
  - New nav item in `navConfig.js`: `Moderation` (`/admin/moderation`) visible to authorized moderators only.
  - **`ModerationQueuePage.jsx`:** Filters (`status`, `targetType`, `reason`, date range `from`/`to`), queue table/cards using existing `Card`, `Badge`, `Skeleton`, `EmptyState`, `ApiErrorState`, keyset `Load more`, detail drawer/modal (`Modal.jsx`) showing full reported content + author/subject/reporter + past moderation audit history, and mandatory-reason confirmation modal for `Hide`, `Restore`, `Remove`, and `Dismiss`.
  - **`SubjectsPage.jsx`:** Optional restricted `Purge Subject` compliance modal (requiring exact subject name confirmation + reason) after archival.
- **Student MFE (`apps/student`):**
  - **`ReportDialog.jsx`:** Accessible `Modal.jsx` triggered from `PostCard.jsx` and `CommentItem.jsx` (disabled on own content; remains enabled on archived subject content), submitting `POST /api/social/reports`.
  - **Moderator Hide (`HIDDEN`) / Remove (`REMOVED`):** Posts and comments with `moderation_status <> 'ACTIVE'` return `404` on direct endpoints (after `SUBJECT` enrollment `403` checks) and are excluded in SQL (`BEFORE ORDER BY ... LIMIT + 1`) from `general`, `following`, `subject`, `author`, `?q=`, `postsCount`, `commentsCount`, comments, and replies.
- **Comment Threads Without Placeholders (Decision D):** User soft-deletion (`soft_delete_discussion_comment_thread`) and moderator `REMOVED` (`trg_comments_cascade_parent_removal`) cascade to child replies atomically. Hiding or removing or deleting any parent comment makes its entire reply thread invisible without emitting `[deleted]` or `[removed]` placeholders while keeping full original records intact in PostgreSQL for audit & investigation.
- **Explicit Report Resolution Only (Decision C):** Direct `PATCH /api/admin/moderation/posts/:postId` or `/comments/:commentId` actions never automatically modify `content_reports.status`; open reports stay open until explicitly updated through `PATCH /api/admin/moderation/reports/:reportId`.
- **Single Moderator & No Subject Purge (Decisions A & E):** Controlled `social:assign-moderator` CLI manages the single `ADMIN` with `can_moderate_social = TRUE`, and subject archival (`PATCH /api/admin/subjects/:subjectId/archive`) remains the sole supported subject retirement workflow.
- **Reply-Thread Probing Hardening (Phase 7.4):** `socialComment.service.js` evaluates target and parent comment `moderationStatus !== 'ACTIVE'` and `parentDeletedAt !== null` (`404`) before validating `parent.parentCommentId !== null` (`400`), preventing hidden/removed reply probing; `updatePostById` (`socialDiscussion.repository.js`) and `updateCommentBodyById` (`socialComment.repository.js`) also enforce `AND moderation_status = 'ACTIVE'` at SQL write boundaries.
- **Production Deployment Privilege Requirement:** Because local development/test runs use the `postgres` role (`rolsuper = true`), production deployments must configure a dedicated non-superuser PostgreSQL application role granted strictly `SELECT, INSERT` on `moderation_audit_logs` (no `UPDATE`, `DELETE`, `TRUNCATE`, or trigger DDL ownership).

---

## Deferred Future Functionality (Explicitly Out of Phase 7 Scope)
- Real-time notifications / WebSockets alerting authors when their content is hidden or removed.
- Automated AI toxicity scoring or threshold-based auto-hiding without human review.
- Appeals workflow, user-to-user blocking, or temporary posting suspensions distinct from Admin `users.blocked`.
