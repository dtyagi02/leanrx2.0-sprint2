# LearnX Social Development — Phase 7 Moderation & Reporting API Contracts

**Status:** Phase 7.0 Proposed Contract Specification (Not Implemented)  
**Base URL:** `/api` (`http://localhost:8080/api`)  
**Existing Auth Baseline:** `requireAuth` (`learnx_token` HttpOnly cookie / Bearer token), CSRF `verifyAllowedOrigin`, Zod `.strict()` body validation, `ApiError` error envelope (`{ timestamp, status, message, fieldErrors }`).

---

## 1. Student Reporting Endpoint (Proposed Phase 7)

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

## 2. Admin / Moderator Endpoints (`/api/admin/moderation` — Proposed Phase 7)

All `/api/admin/moderation/*` endpoints require `requireAuth`, `requireRole(ROLES.ADMIN)`, **plus** explicit `requireModerationCapability()` (`403 Insufficient permissions` if `!req.user.canModerateSocial`), and bypass student subject-enrollment restrictions solely for moderation oversight.

### `GET /api/admin/moderation/reports`
- **Query Params (`listModerationReportsQuerySchema`):**
  - `status`: optional `'PENDING' | 'UNDER_REVIEW' | 'RESOLVED_ACTION_TAKEN' | 'DISMISSED'`
  - `targetType`: optional `'POST' | 'COMMENT'`
  - `reason`: optional `report_reason` enum
  - `from` / `to`: optional ISO-8601 UTC date/datetime bounds filtering `r.created_at >= $from AND r.created_at <= $to` (`400` if invalid or `from > to`)
  - `limit`: `1..50`, default `20`
  - `cursor`: Base64url chronological cursor `{ createdAt, id }` (`400` if invalid)
- **Response (`200 OK`):**
  ```json
  {
    "items": [
      {
        "id": "report-uuid",
        "targetType": "POST",
        "targetId": "post-uuid",
        "reason": "HARASSMENT",
        "details": "...",
        "status": "PENDING",
        "reporter": { "id": "24-hex", "username": "alice_dev", "name": "Alice Dev" },
        "targetAuthor": { "id": "24-hex", "username": "bob_sql", "name": "Bob SQL" },
        "subject": { "id": "24-hex", "name": "Java Programming", "isArchived": false },
        "targetPreview": "First 180 chars of post title/body or comment body",
        "targetModerationStatus": "ACTIVE",
        "createdAt": "2026-12-21T16:00:00.000Z"
      }
    ],
    "countsByStatus": {
      "PENDING": 3,
      "UNDER_REVIEW": 1,
      "RESOLVED_ACTION_TAKEN": 5,
      "DISMISSED": 2
    },
    "nextCursor": "base64url | null",
    "hasNextPage": false
  }
  ```

### `GET /api/admin/moderation/reports/:reportId` (`validateUuidParam('reportId')`)
- **Response (`200 OK`):** Full report details + full target content (title, body, `moderationStatus`, `deletedAt`, parent post summary if `COMMENT`), reporter & author info (excluding `passwordHash`/`tokenVersion`), and recent `moderation_audit_logs` entries for the target (`404` if report missing).

### `PATCH /api/admin/moderation/reports/:reportId` (`validateUuidParam('reportId')`)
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
  - `contentAction`: `'NONE' | 'HIDE_CONTENT' | 'RESTORE_CONTENT' | 'REMOVE_CONTENT'` (required `'NONE'` when `DISMISSED` or `UNDER_REVIEW`; optional/allowed when `RESOLVED_ACTION_TAKEN`)
  - `resolutionNote`: trimmed `1..1000` chars (mandatory for `DISMISSED` and `RESOLVED_ACTION_TAKEN` or any `contentAction !== 'NONE'`)
  - `expectedReportStatus` / `expectedModerationStatus`: optional optimistic concurrency guards returning `409 Conflict` if another moderator transitioned the report or target concurrently.
- **Rules & Transaction:**
  - Locks in deterministic order (`subjects FOR SHARE` -> `discussion_posts FOR UPDATE` -> `discussion_comments FOR UPDATE` -> `content_reports FOR UPDATE`).
  - Closed reports (`RESOLVED_ACTION_TAKEN`, `DISMISSED`) return `409 Report is already closed`.
  - `RESTORE_CONTENT` on `REMOVED` content returns `409 Permanently removed content cannot be restored`.
  - Inserts immutable `moderation_audit_logs` record(s) inside the same `withPgTransaction()`.
- **Response (`200 OK`):** `{ report: { id, status, resolutionNote, reviewedBy, reviewedAt }, targetModerationStatus }`.

### `PATCH /api/admin/moderation/posts/:postId` & `PATCH /api/admin/moderation/comments/:commentId` (`validateUuidParam`)
- **Direct Content Moderation Body (`.strict()`):**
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
- **Idempotency & Error Handling:**
  - Rejects `RESTORE_CONTENT` when current status is `REMOVED` (`409`) or already `ACTIVE` without `HIDE_CONTENT` (`409 Content is already ACTIVE` or idempotent no-op when `expectedModerationStatus` omitted? Standard: if `currentStatus === targetStatus` and no `expectedModerationStatus` conflict -> return `200 { ..., changed: false }` without duplicating audit entries; if `expectedModerationStatus` mismatches -> `409 Conflict`).
  - When hiding/removing a post or comment with open `PENDING`/`UNDER_REVIEW` reports, resolves linked open reports as `RESOLVED_ACTION_TAKEN` or keeps separate report resolution explicit (locked deterministically by `report.id ASC`).
- **Response (`200 OK`):** `{ targetType, targetId, moderationStatus, moderatedAt, moderationReason, changed }`.

### `GET /api/admin/moderation/audit-logs`
- **Query:** `targetType` (optional `'POST' | 'COMMENT' | 'SUBJECT'`), `action` (optional `moderation_action`), `from` / `to` (optional ISO bounds), `limit` (`1..50`, default `20`), `cursor` (`{ createdAt, id }`).
- **Response (`200 OK`):** `{ items: [ModerationAuditItem], nextCursor, hasNextPage }` ordered `created_at DESC, id DESC`.

### `POST /api/admin/subjects/:subjectId/purge` (`validateObjectIdParam('subjectId')`)
- **Body (`purgeSubjectSchema` `.strict()`):** `{ confirmSubjectName: string, reason: string (1..500) }`.
- **Rules:** Validates exact case-sensitive `confirmSubjectName === subject.name` (`400`), locks subject `FOR UPDATE`, counts subject-scoped `discussion_posts`, `discussion_comments`, `discussion_post_likes`, and `content_reports`, writes `PURGE_SUBJECT` audit snapshot to zero-FK `moderation_audit_logs` before deleting social rows and deleting the subject row.
- **Response (`200 OK`):** `{ purged: true, subjectId, deletedPostsCount, deletedCommentsCount, deletedLikesCount, deletedReportsCount }`.
