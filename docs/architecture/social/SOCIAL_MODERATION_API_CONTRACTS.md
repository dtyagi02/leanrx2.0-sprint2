# LearnX Social Development — Phase 7 Moderation & Reporting API Contracts

**Status:** Phase 7.2 Backend Implemented & Verified (Frontend UI Pending Phase 7.3)  
**Base URL:** `/api` (`http://localhost:8080/api`)  
**Existing Auth Baseline:** `requireAuth` (`learnx_token` HttpOnly cookie / Bearer token), CSRF `verifyAllowedOrigin`, Zod `.strict()` body validation, `ApiError` error envelope (`{ timestamp, status, message, fieldErrors }`).  
**Identity Exposure:** `GET /api/auth/me` and `POST /api/auth/login` include `canModerateSocial: boolean` for `ADMIN` accounts (loaded live from PostgreSQL by `requireAuth`). Clients cannot modify `canModerateSocial` via HTTP.

---

## 1. Student Reporting Endpoint (Implemented — Phase 7.2)

### `POST /api/social/reports`
- **Auth / Role:** `requireAuth`, `requireRole(ROLES.STUDENT)` (`!blocked`), `socialWriteLimiter` (`60 req / 15 min` prod/dev, `1000` test).
- **Body (`createReportSchema` `.strict()`):**
  ```json
  {
    "targetType": "POST",
    "targetId": "11111111-1111-4111-8111-111111111111",
    "reason": "HARASSMENT",
    "details": "Optional explanation up to 1000 characters."
  }
  ```
  - `targetType`: `'POST' | 'COMMENT'` (`COMMENT` covers both top-level comments and 1-level replies).
  - `targetId`: valid PostgreSQL UUID (`400` if invalid).
  - `reason`: `'SPAM' | 'HARASSMENT' | 'HATE_SPEECH' | 'MISINFORMATION' | 'OFF_TOPIC' | 'INAPPROPRIATE_CONTENT' | 'OTHER'`.
  - `details`: optional trimmed string `0..1000` chars.
- **Deterministic Evaluation Sequence:**
  1. Target lookup (`discussion_posts` or `discussion_comments` + parent post + subject archival) → `404` if missing.
  2. If parent post `scope === 'SUBJECT'`, check caller eligible enrollment (`ENROLLED`, `IN_PROGRESS`, `COMPLETED`) → `403 Active enrollment in this subject is required`.
  3. Active visibility check (`deleted_at IS NULL AND moderation_status = 'ACTIVE'` on post and, for comments, parent post too) → `404 Post not found` / `404 Comment not found`.
  4. Self-report check (`target.author_id === req.user.pgId`) → `400 You cannot report your own content`.
  5. Open duplicate check (`uq_reports_open_*` on `PENDING`/`UNDER_REVIEW`) → `409 You have already reported this content`. *(Permitted after a prior report was `DISMISSED` or `RESOLVED_ACTION_TAKEN`.)*
  6. Note: **Archived subjects (`subjects.is_archived = TRUE`) allow reporting (`201`)**.
- **Response (`201 Created`):**
  ```json
  {
    "id": "uuid",
    "targetType": "POST",
    "targetId": "11111111-1111-4111-8111-111111111111",
    "reason": "HARASSMENT",
    "status": "PENDING",
    "createdAt": "2026-12-21T16:00:00.000Z"
  }
  ```

---

## 2. Admin / Moderator Endpoints (`/api/admin/moderation` — Implemented Phase 7.2)

All `/api/admin/moderation/*` endpoints require `requireAuth` + `requireModerationCapability()` (`403 Insufficient moderation permissions` unless `role === 'ADMIN'`, `canModerateSocial === true`, and `!blocked`). Moderators inspect both `GENERAL` and `SUBJECT` reports without student course enrollment while remaining forbidden (`403`) on student `/api/social/*` routes.

### `GET /api/admin/moderation/reports`
- **Query Params (`listModerationReportsQuerySchema`):**
  - `status`: optional `'PENDING' | 'UNDER_REVIEW' | 'RESOLVED_ACTION_TAKEN' | 'DISMISSED'`
  - `targetType`: optional `'POST' | 'COMMENT'`
  - `reason`: optional `report_reason` enum
  - `from` / `to`: optional ISO-8601 UTC date/datetime bounds filtering `r.created_at >= $from AND r.created_at <= $to` (`400` if invalid or `from > to`)
  - `limit`: `1..50`, default `20`
  - `cursor`: Base64url chronological cursor `{ createdAt, id }` (`400` if invalid)
- **Response (`200 OK`):** `{ items, countsByStatus, nextCursor, hasNextPage }` where each item includes `targetPreview`, `targetModerationStatus`, `targetDeletedAt`, safe `reporter` / `targetAuthor` (`{ id, username, name } | null`), and `subject` (`{ id, name, isArchived } | null`).

### `GET /api/admin/moderation/reports/:reportId` (`validateUuidParam('reportId')`)
- **Response (`200 OK`):** Full report metadata (`id`, `targetType`, `targetId`, `reason`, `details`, `status`, `resolutionNote`, `reviewedBy`, `reviewedAt`, `createdAt`, `updatedAt`), safe `reporter`, full `target` (`title`, `body`, `scope`, `moderationStatus`, `moderatedAt`, `moderationReason`, `deletedAt`, `parentCommentId`, `parentPostId`, `parentPostTitle`, `author`, `subject`), and `auditHistory` (`moderation_audit_logs` entries for the target/report).

### `PATCH /api/admin/moderation/reports/:reportId` (`validateUuidParam('reportId')`, `moderationWriteLimiter`)
- **Body (`reviewReportSchema` `.strict()`):**
  ```json
  {
    "status": "RESOLVED_ACTION_TAKEN",
    "contentAction": "HIDE_CONTENT",
    "resolutionNote": "Violates community respectful discussion guideline #2.",
    "expectedReportStatus": "PENDING",
    "expectedModerationStatus": "ACTIVE"
  }
  ```
  - `status`: `'UNDER_REVIEW' | 'RESOLVED_ACTION_TAKEN' | 'DISMISSED'`
  - `contentAction`: `'NONE'` (required for `UNDER_REVIEW` and `DISMISSED`) or `'HIDE_CONTENT' | 'RESTORE_CONTENT' | 'REMOVE_CONTENT'` (required when `status === 'RESOLVED_ACTION_TAKEN'`)
  - `resolutionNote`: trimmed `1..1000` chars (mandatory when closing with `DISMISSED` or `RESOLVED_ACTION_TAKEN`)
  - `expectedReportStatus` / `expectedModerationStatus`: optional optimistic concurrency guards returning `409 Conflict` if committed state changed concurrently.
- **Rules & Transaction:** Locks deterministically (`subjects FOR SHARE` -> `discussion_posts FOR UPDATE` -> `discussion_comments FOR UPDATE` -> `content_reports FOR UPDATE`), rejects closed reports (`409`), rejects `RESTORE_CONTENT` on `REMOVED` targets (`409`), and inserts an immutable `moderation_audit_logs` record inside the same `withPgTransaction()`.
- **Response (`200 OK`):** `{ report: { id, status, reviewedBy, reviewedAt, resolutionNote, updatedAt }, targetModerationStatus }`.

### `PATCH /api/admin/moderation/posts/:postId` & `PATCH /api/admin/moderation/comments/:commentId` (`validateUuidParam`, `moderationWriteLimiter`)
- **Direct Content Moderation Body (`moderateContentSchema` `.strict()`):**
  ```json
  {
    "action": "HIDE_CONTENT",
    "reason": "Off-topic spam advertising external services.",
    "expectedModerationStatus": "ACTIVE"
  }
  ```
  - `action`: `'HIDE_CONTENT' | 'RESTORE_CONTENT' | 'REMOVE_CONTENT'`
  - `reason`: mandatory trimmed string `1..500` chars (`400` if blank)
  - `expectedModerationStatus`: optional optimistic guard (`409` on concurrent state mismatch)
- **Strict State Transitions & Report Isolation:**
  - `HIDE_CONTENT` requires `ACTIVE` (`409` otherwise); `RESTORE_CONTENT` requires `HIDDEN` (`409 Permanently removed content cannot be restored` on `REMOVED`); `REMOVE_CONTENT` requires `ACTIVE | HIDDEN` (`409` if already `REMOVED`).
  - Moderator `REMOVE_CONTENT` on a parent comment cascades `'REMOVED'` to child replies via PostgreSQL trigger `trg_comments_cascade_parent_removal` without overwriting original `body` text or `deleted_at`.
  - Direct content moderation **never** automatically resolves open reports; open reports remain explicit through `PATCH /api/admin/moderation/reports/:reportId`.
  - Writes one immutable `moderation_audit_logs` row inside the same `withPgTransaction()`.
- **Response (`200 OK`):** `{ targetType, targetId, moderationStatus, moderatedAt, moderationReason }`.

### `GET /api/admin/moderation/audit-logs`
- **Query (`listAuditLogsQuerySchema`):** `targetType` (optional `'POST' | 'COMMENT'`), `action` (optional `'HIDE_CONTENT' | 'RESTORE_CONTENT' | 'REMOVE_CONTENT' | 'MARK_UNDER_REVIEW' | 'DISMISS_REPORT'`), `from` / `to` (optional ISO bounds), `limit` (`1..50`, default `20`), `cursor` (`{ createdAt, id }`).
- **Response (`200 OK`):** `{ items: [ModerationAuditItem], nextCursor, hasNextPage }` ordered `created_at DESC, id DESC`.

> **Subject Deletion / Purge Policy (Decision E):** Permanent subject purging (`POST /api/admin/subjects/:subjectId/purge`) is explicitly excluded from Phase 7. Subject retirement continues exclusively through archival (`PATCH /api/admin/subjects/:subjectId/archive`).
