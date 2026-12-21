# LearnX Social System — REST API Contracts

**Base URL:** `/api` (`http://localhost:8080/api`)  
**Authentication:** `learnx_token` HttpOnly cookie or `Authorization: Bearer <jwt>` checked on every route via `requireAuth`.  
**Error Contract:** Matches `ApiError` (`{ timestamp, status, message, fieldErrors }`).  
**Identity Rule:** Author, follower, liker, reporter, and moderator IDs are **always** taken from `req.user.pgId`.  
**Rate Limiting:** All social write endpoints (`POST`, `PUT`, `PATCH`, `DELETE` under `/api/social/*`) enforce `socialWriteLimiter` (`60 requests / 15 min` in dev/prod; `1000` in `NODE_ENV === 'test'`).

---

## 1. Identifier, Validation & Standardized Cursor Rules

| Identifier Field | External Format | Validator | Internal Column |
|---|---|---|---|
| `studentId` / `authorId` / `subjectId` | Existing 24-hex compatibility ID (`legacy_mongo_id`) | `assertObjectId()` / `validateObjectIdParam()` | Resolved via repository to `users.id` / `subjects.id` (`UUID`) |
| `postId` / `commentId` / `parentCommentId` / `reportId` / `auditLogId` | Native PostgreSQL UUID | `assertUuid()` / `validateUuidParam()` | Direct `UUID` PK |

**Standardized Pagination Envelope & Cursors:**
- Every paginated endpoint returns `{ items: [...], nextCursor: string | null, hasNextPage: boolean }`.
- **Chronological endpoints** (posts feeds, comments, followers, following, moderation reports, moderation audit logs) encode cursor as Base64url JSON **`{ "createdAt": "<ISO-8601 UTC>", "id": "<UUID>" }`** (where `id` for `followers`/`following` is the `follower_id`/`following_id` UUID).
- **Student discovery search** (`GET /api/social/profiles/search`) encodes cursor as Base64url JSON **`{ "sortKey": "<lowercase_username>", "id": "<UUID>" }`**.
- Any malformed Base64url, missing/invalid field, invalid timestamp, or non-UUID `id` returns **`400 Invalid pagination cursor`**.
- `limit`: coerced integer `1..50` (default `20`; `1..30` default `15` for profile search).

---

## 2. Profiles (`/api/social/profiles` — `requireAuth`, `requireRole('STUDENT')`)

### `GET /api/social/profiles/me`
- **Auth / Authz:** Authenticated `STUDENT`, `!blocked`.
- **Response (`200`):**
  ```json
  {
    "id": "6b1102871534797d6abcaeaa",
    "username": "devansh",
    "name": "devansh",
    "bio": "Learning Java and PostgreSQL.",
    "role": "STUDENT",
    "followersCount": 3,
    "followingCount": 5,
    "postsCount": 2,
    "isOwnProfile": true,
    "isFollowing": false,
    "createdAt": "2026-12-03T05:37:00.000Z"
  }
  ```
- **DB Ops:** Query `users` by `id = req.user.pgId` + follower/following counts on `student_follows` + active post count on `discussion_posts`.

### `PATCH /api/social/profiles/me`
- **Auth / Authz:** Authenticated `STUDENT`, `!blocked`.
- **Body (`updateProfileSchema` `.strict()`):** `{ name?: string (trimmed, 1..100), bio?: string (trimmed, 0..300) }`. At least one field required; supplying `username`, `role`, `blocked`, or `id` fails Zod `.strict()` validation with `400`.
- **Response (`200`):** Updated profile object (`GET /me` shape).
- **DB Ops:** `UPDATE users SET name = COALESCE($1, name), bio = COALESCE($2, bio) WHERE id = $3`.

### `GET /api/social/profiles/search?q=&limit=&cursor=`
- **Auth / Authz:** Authenticated `STUDENT`, `!blocked`.
- **Query:** `q` (`0..50`), `limit` (`1..30`, default `15`), `cursor` (`{ sortKey, id }`).
- **Response (`200`):** `{ items: [StudentProfileSummary], nextCursor, hasNextPage }`. Filters `role = 'STUDENT' AND blocked = FALSE`, ordered deterministically `LOWER(username) ASC, id ASC`.

### `GET /api/social/profiles/:studentId`
- **Auth / Authz:** `requireAuth`, **`requireRole('STUDENT')`**, `validateObjectIdParam('studentId')`.
- **Rules:** Target must have `role = 'STUDENT'` and `blocked = FALSE` (`404 Student not found` otherwise). `postsCount` reflects only posts visible to the requesting student (`GENERAL` + enrolled `SUBJECT` posts).
- **Response (`200`):** Profile object (`GET /me` shape with `isOwnProfile` and `isFollowing`).

---

## 3. Follows (`/api/social/follows` — `requireAuth`, `requireRole('STUDENT')`)

### `POST /api/social/follows/:studentId` & `DELETE /api/social/follows/:studentId`
- **Auth / Authz:** Authenticated `STUDENT`, `!blocked`, `validateObjectIdParam('studentId')`.
- **Rules:**
  - Target equals caller (`req.user.pgId`) → `400 You cannot follow yourself`.
  - Target missing, `ADMIN`, or `blocked = TRUE` → `404 Student not found`.
  - `POST`: `INSERT INTO student_follows (follower_id, following_id) VALUES ($1, $2) ON CONFLICT (follower_id, following_id) DO NOTHING` (idempotent & concurrency-safe).
  - `DELETE`: `DELETE FROM student_follows WHERE follower_id = $1 AND following_id = $2` (idempotent).
- **Response (`200`):** `{ followingStudentId, following: boolean, followersCount, followingCount }`.

### `GET /api/social/follows/:studentId/followers` & `GET /api/social/follows/:studentId/following`
- **Auth / Authz:** Authenticated `STUDENT`, `!blocked`, `validateObjectIdParam('studentId')`. Target must be active `STUDENT` (`404` otherwise).
- **Query:** `limit` (`1..50`, default `20`), `cursor` (`{ createdAt, id }` where `id` is the connected user's PostgreSQL UUID).
- **Response (`200`):** `{ items: [{ id, username, name, bio, isFollowing, followedAt }], nextCursor, hasNextPage }`. Excludes `blocked = TRUE` users in SQL.

---

## 4. Posts & Feeds (`/api/social/posts` — `requireAuth`, `requireRole('STUDENT')`)

### `POST /api/social/posts`
- **Auth / Authz:** Authenticated `STUDENT`, `!blocked`.
- **Body (`createPostSchema`):** `{ scope: 'GENERAL' | 'SUBJECT', subjectId: string | null, title: string (1..180), body: string (1..4000) }`.
  - `scope === 'GENERAL'` requires `subjectId` null/omitted (`400` otherwise).
  - `scope === 'SUBJECT'` requires valid 24-hex `subjectId` (`400` otherwise).
- **Checks (for `SUBJECT`):** Subject exists (`404`), caller has eligible enrollment `status IN ('ENROLLED', 'IN_PROGRESS', 'COMPLETED')` (`403`), subject is not archived `is_archived = FALSE` (`409 This subject is archived and discussions are read-only`).
- **Response (`201`):** Full `PostItem` (`id` UUID, `scope`, `subjectId`, `subject`, `author`, `title`, `body`, `likesCount: 0`, `commentsCount: 0`, `likedByMe: false`, `isAuthor: true`, `createdAt`, `updatedAt`).

### `GET /api/social/posts`
- **Auth / Authz:** Authenticated `STUDENT`, `!blocked`.
- **Query:** `feed` (`'general'` default \| `'following'` \| `'subject'` \| `'author'`), `subjectId` (required if `feed === 'subject'`), `authorId` (required if `feed === 'author'`), `q` (`0..100`), `limit` (`1..50`, default `20`), `cursor` (`{ createdAt, id }`).
- **Checks:**
  - `feed === 'general'`: returns `GENERAL` posts, preserving orphaned posts (`author_id IS NULL`, `author: null`) while excluding blocked/non-student authors.
  - `feed === 'subject'`: verify subject exists (`404`) and eligible enrollment (`403`); preserves orphaned posts (`author_id IS NULL`, `author: null`) and returns `200` even if `subject.is_archived = TRUE` (with `subject.isArchived: true`).
  - `feed === 'author'`: verify target active non-blocked `STUDENT` (`404 Student not found` if missing/blocked/admin); returns active `STUDENT` author's `GENERAL` + viewer-enrolled `SUBJECT` posts.
  - `feed === 'following'`: matches active non-blocked followed `STUDENT` authors (`student_follows`) across `GENERAL` + viewer-enrolled `SUBJECT` posts.
  - `viewer_enrollments` CTE (`status IN ('ENROLLED', 'IN_PROGRESS', 'COMPLETED')`) and `?q=` keyword filter (`ESCAPE E'\\'`) apply inside SQL before `LIMIT + 1` across all feed modes.
- **Response (`200`):** `{ items: [PostItem], nextCursor, hasNextPage }`.

### `GET /api/social/posts/:postId`, `PATCH /api/social/posts/:postId`, `DELETE /api/social/posts/:postId`
- **Auth / Authz:** Authenticated `STUDENT`, `!blocked`, `validateUuidParam('postId')`.
- **Evaluation Order (Unified across all three):**
  1. Load post + subject archival status (`404` if nonexistent).
  2. If `post.scope === 'SUBJECT'`, verify caller has eligible enrollment `status IN ('ENROLLED', 'IN_PROGRESS', 'COMPLETED')` (`403` if missing — checked *before* deleted/hidden state).
  3. Verify `deleted_at IS NULL AND moderation_status = 'ACTIVE'` (`404` if deleted/hidden/removed).
  4. For `PATCH` and `DELETE`: if `post.scope === 'SUBJECT' && subject.is_archived` → `409 Conflict`; if `post.author_id !== req.user.pgId` → `403`.
- **Bodies & Responses:**
  - `GET` → `200 PostItem`.
  - `PATCH` body `{ title?: string (1..180), body?: string (1..4000) }` (`.strict()`, min 1 field) → `200 PostItem`.
  - `DELETE` sets `deleted_at = NOW(), deleted_by = req.user.pgId` → `200 { id, deleted: true, deletedAt }`.

---

## 5. Comments & 1-Level Replies (`requireAuth`, `requireRole('STUDENT')`)

### `GET /api/social/posts/:postId/comments` & `POST /api/social/posts/:postId/comments`
- **Auth / Authz:** Authenticated `STUDENT`, `!blocked`, `validateUuidParam('postId')`. Runs unified post lookup -> `SUBJECT` enrollment check (`403`) -> post active check (`404`). `POST` also locks subject/post inside `withPgTransaction()` and verifies `!subject.is_archived` (`409`).
- **`GET` Query & Response (`200`):** `limit` (`1..50`, default `20`), `cursor` (`{ createdAt, id }` encoding microsecond-exact PostgreSQL UTC timestamp + UUID, ascending `created_at ASC, id ASC`). Returns `{ items: [CommentThreadItem], nextCursor, hasNextPage }` with single-query batched `replies[]`. Deleted childless comments are omitted; deleted top-level parents with active replies return safe placeholder (`isDeleted: true`, `body: "[deleted]"`, `author: null`, `canReply: false`).
- **`POST` Body:** `{ body: string (1..2000), parentCommentId?: UUID | null }` (`.strict()`). Rejects nested depth > 1 (`400 Nested replies deeper than one level are not permitted`), cross-post parents (`400`), or deleted parents (`400 Cannot reply to a deleted comment`).
- **Response (`201`):** Created comment object (`{ id, postId, parentCommentId, author, body, isDeleted, isAuthor, canReply, replies, createdAt, updatedAt }`).

### `POST /api/social/comments/:commentId/replies`
- **Auth / Authz:** Authenticated `STUDENT`, `!blocked`, `validateUuidParam('commentId')`. Resolves parent comment + parent post + subject archival inside `withPgTransaction()` with `subjects (FOR SHARE) -> discussion_posts (FOR SHARE) -> discussion_comments (FOR SHARE)` locking order.
- **Body (`createReplySchema` `.strict()`):** `{ body: string (1..2000) }`.
- **Rules:** Enforces subject enrollment (`403`), active post (`404`), writable non-archived subject (`409`), top-level parent only (`parent_comment_id IS NULL`, else `400 Nested replies deeper than one level are not permitted`), and active parent (`deleted_at IS NULL`, else `400 Cannot reply to a deleted comment`).
- **Response (`201`):** Created 1-level reply object (`canReply: false`).

### `PATCH /api/social/comments/:commentId` & `DELETE /api/social/comments/:commentId`
- **Auth / Authz:** Authenticated `STUDENT`, `!blocked`, `validateUuidParam('commentId')`.
- **Evaluation Order (locked `subjects -> discussion_posts -> discussion_comments FOR UPDATE`):** Load comment + parent post + subject archival -> if parent post `scope === 'SUBJECT'`, verify eligible enrollment (`403`) -> verify parent post active AND comment active (`404`) -> verify `!subject.is_archived` (`409`) -> verify `comment.author_id === req.user.pgId` (`403`).
- **`PATCH` Body:** `{ body: string (1..2000) }` (`.strict()`) -> `200` updated comment.
- **`DELETE`:** Soft-deletes comment (`deleted_at = NOW(), deleted_by = req.user.pgId`) -> `200 { id, postId, deleted: true, deletedAt }`.

---

## 6. Post Likes (`requireAuth`, `requireRole('STUDENT')`)

### `PUT /api/social/posts/:postId/like` & `DELETE /api/social/posts/:postId/like`
- **Auth / Authz:** Authenticated `STUDENT`, `!blocked`, `validateUuidParam('postId')`.
- **Evaluation Order:** Post lookup -> acquire share locks (`subjects` if `SUBJECT`, then `discussion_posts`) -> if `SUBJECT`, verify eligible enrollment (`403`) -> verify active post (`404`) -> verify `!subject.is_archived` (`409`).
- **Response (`200`):** `{ postId, liked: true | false, likesCount, changed }`. Executed idempotently inside `withPgTransaction()` (`INSERT ... ON CONFLICT DO NOTHING` / `DELETE`) cleanly under concurrent clicks.

---

## 7. Reporting, Moderation & Subject Archival (`/api/social/reports`, `/api/admin/moderation`, `/api/admin/subjects`)

> Full Phase 7.0 moderation contracts, error codes, and optimistic concurrency guards are detailed in [`SOCIAL_MODERATION_API_CONTRACTS.md`](./SOCIAL_MODERATION_API_CONTRACTS.md).

### `POST /api/social/reports` (`requireAuth`, `requireRole('STUDENT')`, `socialWriteLimiter`)
- **Body (`createReportSchema`):** `{ targetType: 'POST' | 'COMMENT', targetId: UUID, reason: report_reason, details?: string (0..1000) }`.
- **Evaluation Order:** Lookup target + parent post -> if `SUBJECT`, verify eligible enrollment (`403`) -> verify target (and parent post) not soft-deleted and not `REMOVED`/`HIDDEN` (`404`) -> reject self-reports (`400`) -> allow reporting even if `subject.is_archived = TRUE` -> duplicate open report (`PENDING`/`UNDER_REVIEW`) by same user returns `409 You have already reported this content` (re-reporting after prior resolution is allowed).
- **Response (`201`):** `{ id, targetType, targetId, reason, status: 'PENDING', createdAt }`.

### `GET /api/admin/moderation/reports` (`requireAuth`, `requireRole('ADMIN')`, `requireModerationCapability()`)
- **Query:** `status` (optional), `targetType` (optional), `reason` (optional), `from` / `to` (optional ISO date bounds), `limit` (`1..50`, default `20`), `cursor` (`{ createdAt, id }`).
- **Response (`200`):** `{ items: [AdminReportSummary], countsByStatus, nextCursor, hasNextPage }`. Bypasses student enrollment cleanly for moderation oversight.

### `GET /api/admin/moderation/reports/:reportId` (`requireAuth`, `requireRole('ADMIN')`, `validateUuidParam('reportId')`)
- **Response (`200`):** Full report + target post/comment + parent subject metadata + audit log entries for target. (`404` if missing.)

### `PATCH /api/admin/moderation/reports/:reportId` (`requireAuth`, `requireRole('ADMIN')`, `validateUuidParam('reportId')`)
- **Body (`moderateReportSchema`):** `{ status: 'UNDER_REVIEW' | 'RESOLVED_ACTION_TAKEN' | 'DISMISSED', contentAction?: 'NONE' | 'HIDE_CONTENT' | 'RESTORE_CONTENT' | 'REMOVE_CONTENT', resolutionNote: string (1..1000) }`.
- **Rules & Transaction (`withPgTransaction`):**
  - Locks report (`FOR UPDATE`); cannot transition an already `'RESOLVED_ACTION_TAKEN'` or `'DISMISSED'` report unless explicitly rejected (`409 Report is already closed`).
  - `RESTORE_CONTENT` on `'REMOVED'` content returns `409 Permanently removed content cannot be restored`.
  - Updates report, optional target `moderation_status`, and inserts immutable `moderation_audit_logs` record with target & moderator snapshots atomically.
- **Response (`200`):** Updated report + resulting target moderation status.

### `PATCH /api/admin/moderation/posts/:postId` & `PATCH /api/admin/moderation/comments/:commentId` (`requireAuth`, `requireRole('ADMIN')`, `validateUuidParam`)
- **Body:** `{ action: 'HIDE_CONTENT' | 'RESTORE_CONTENT' | 'REMOVE_CONTENT', reason: string (1..500) }`.
- **Rules:** Atomically updates `moderation_status`, appends `moderation_audit_logs` with full snapshots, and rejects restoring `'REMOVED'` content (`409`).
- **Response (`200`):** `{ targetType, targetId, moderationStatus, moderatedAt, moderationReason }`.

### `GET /api/admin/moderation/audit-logs` (`requireAuth`, `requireRole('ADMIN')`)
- **Query:** `targetType` (optional `'POST' | 'COMMENT' | 'SUBJECT'`), `limit` (`1..50`, default `20`), `cursor` (`{ createdAt, id }`).
- **Response (`200`):** `{ items: [ModerationAuditItem], nextCursor, hasNextPage }`. Each `ModerationAuditItem` includes `id`, `action`, `targetType`, `moderatorExternalId`, `moderatorUsernameSnapshot`, `postExternalId`, `commentExternalId`, `reportExternalId`, `targetExternalId`, `targetAuthorExternalId`, `targetAuthorUsernameSnapshot`, `targetSubjectExternalId`, `targetSubjectNameSnapshot`, `targetTitleSnapshot`, `targetBodySnapshot`, `reportReasonSnapshot`, `reportDetailsSnapshot`, `purgeCounts` (`null` except for `PURGE_SUBJECT`), `reason`, `previousState`, `newState`, and `createdAt`.

### Subject Archival & Exceptional Purge (`requireAuth`, `requireRole('ADMIN')`)
- **`PATCH /api/admin/subjects/:subjectId/archive`** *(Social Phase 3, `validateObjectIdParam('subjectId')`)*: Body `{ archived: boolean }` -> sets `is_archived` and `archived_at` (`NOW()` or `NULL`) on `subjects`, preserving all enrollments and discussions (`200`).
- **`DELETE /api/subjects/:id`** *(existing LMS endpoint, guarded in Social Phase 3)*: Succeeds (`204`) when zero `discussion_posts` exist for the subject; returns `409 Subject has discussion history; archive the subject instead` when `discussion_posts` reference it.
- **`POST /api/admin/subjects/:subjectId/purge`** *(Social Phase 7, `validateObjectIdParam('subjectId')`)*: Exceptional compliance purge. Body `{ confirmSubjectName: string, reason: string (1..500) }`. Validates exact case-sensitive `confirmSubjectName === subject.name` (`400`), locks subject inside `withPgTransaction()`, computes `purgeCounts` (`{ deletedPostsCount, deletedCommentsCount, deletedLikesCount, deletedReportsCount }`), writes immutable `PURGE_SUBJECT` entry to zero-FK `moderation_audit_logs` (preserving `purge_counts` + subject/moderator snapshots) **before** removing subject-scoped reports/likes/comments/posts and deleting `subjects` (`200 { purged: true, subjectId, deletedPostsCount, deletedCommentsCount, deletedLikesCount, deletedReportsCount }`). Because `moderation_audit_logs` has no foreign keys, deleting associated social entities never triggers an update on existing audit rows.
