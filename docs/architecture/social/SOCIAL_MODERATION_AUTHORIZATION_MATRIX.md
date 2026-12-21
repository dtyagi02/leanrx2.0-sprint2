# LearnX Social Development — Phase 7 Moderation Authorization Matrix

**Status:** Phase 7.0 Proposed Authorization & Capability Specification (Not Implemented)

---

## 1. Moderator Privilege Separation Analysis

### Existing Codebase Baseline (`0002`, `identity.constants.js`, `admin.routes.js`)
- Currently `users.role` is strictly `ENUM ('STUDENT', 'ADMIN')` with no dedicated `MODERATOR` role or fine-grained admin permission column.
- Existing LMS admin endpoints (`/api/admin/students`, `/api/admin/subjects`, `/api/admin/reports`) enforce `requireRole(ROLES.ADMIN)`.
- Existing social endpoints (`/api/social/*`) enforce `requireRole(ROLES.STUDENT)` — `ADMIN` receives `403`.

### Proposed Phase 7 Capability Guard (`can_moderate_social`)
Do not silently assume every `ADMIN` holds social moderation privileges:
- Add `can_moderate_social BOOLEAN NOT NULL DEFAULT TRUE` (or `DEFAULT FALSE` with explicit grant for moderation accounts — recommended `DEFAULT FALSE` for least privilege, set `TRUE` cleanly for seeded primary admin and explicit test/production moderators via admin config or migration option, OR a dedicated capability middleware `requireModerationPermission()`).
- Evaluated **in addition to** `requireAuth` and `requireRole(ROLES.ADMIN)` on all `/api/admin/moderation/*` and `/api/admin/subjects/:subjectId/purge` routes.
- An `ADMIN` without `can_moderate_social = TRUE` retains curriculum/student LMS access (`/api/admin/subjects`, `/api/admin/students`, `/api/admin/reports`) and receives `403 Insufficient moderation permissions` on `/api/admin/moderation/*`.
- Neither `ADMIN` nor moderator accounts ever receive access to student-facing `/api/social/*` endpoints (`403`).

---

## 2. Role & Capability Matrix

| Action / Endpoint | Unauth | Blocked Student | Student (Non-Enrolled in Subject X) | Student (Enrolled `ENROLLED` / `IN_PROGRESS` / `COMPLETED` in Subject X) | Admin (`can_moderate_social = FALSE`) | Authorized Moderator (`ADMIN` + `can_moderate_social = TRUE`) |
|---|---|---|---|---|---|---|
| View active `GENERAL` post / comments / feeds | `401` | `403` | `200` | `200` | `403` (`/api/social/*`) | `403` on `/api/social/*` |
| View active `SUBJECT X` post / comments / feeds / search | `401` | `403` | `403` | `200` (even if `is_archived`) | `403` (`/api/social/*`) | `403` on `/api/social/*`; review via `/api/admin/moderation/*` |
| Submit report on active `GENERAL` content (`POST /api/social/reports`) | `401` | `403` | `201` (`400` self-report; `409` open dup) | `201` (`400` self-report; `409` open dup) | `403` | `403` |
| Submit report on active `SUBJECT X` content (`POST /api/social/reports`) | `401` | `403` | `403` *(checked before target visibility)* | `201` (allowed even if `is_archived`) | `403` | `403` |
| View moderation queue & report details (`GET /api/admin/moderation/reports*`) | `401` | `403` | `403` | `403` | `403` | `200` (explicit moderation access across general & subject content) |
| Dismiss report / Mark under review (`PATCH .../reports/:id`) | `401` | `403` | `403` | `403` | `403` | `200` (`409` if already closed / mismatch) |
| Hide content (`HIDE_CONTENT`) | `401` | `403` | `403` | `403` | `403` | `200` (`409` if `REMOVED` or optimistic mismatch) |
| Restore hidden content (`RESTORE_CONTENT`) | `401` | `403` | `403` | `403` | `403` | `200` from `HIDDEN` (`409` if `REMOVED`) |
| Remove content (`REMOVE_CONTENT`) | `401` | `403` | `403` | `403` | `403` | `200` (terminal state) |
| View moderation audit history (`GET /api/admin/moderation/audit-logs`) | `401` | `403` | `403` | `403` | `403` | `200` |
| Exceptional subject purge (`POST /api/admin/subjects/:id/purge`) | `401` | `403` | `403` | `403` | `403` | `200` (with exact subject name + reason) |

---

## 3. Edge-Case & Abuse-Prevention Behavior

1. **Blocked Students:** `requireAuth` rejects immediately (`403`, clears cookie); cannot submit reports, read feeds, or trigger duplicate report probes.
2. **Deleted Users (`users` row deleted or `author_id = NULL`):** Active `GENERAL`/eligible `SUBJECT` posts remain reportable by other eligible students (`author: null`); audit logs retain `target_author_external_id` and `target_author_username_snapshot` cleanly without FKs.
3. **Deleted Content (`deleted_at IS NOT NULL`):** Students get `404` on `/api/social/reports` (checked **after** `SUBJECT` enrollment `403` so non-enrolled users cannot enumerate whether a deleted/hidden subject post ID exists). Moderators reviewing an existing report on user-deleted content still see `[User Soft-Deleted]` metadata and can resolve/dismiss the open report (`MODERATION_AUDIT_LOGS` retains full history).
4. **Archived Subjects (`is_archived = TRUE`):** Enrolled students keep `200` read and `201` reporting access; new posts/comments/replies/likes still fail `409`. Moderators can hide/remove/restore or review reports regardless of subject archival status.
5. **Unenrolled Students:** Never receive report existence, target title/body, or count discrepancies on `SUBJECT` posts (`403` before `404` on `/posts/:id`, `/comments`, `/like`, `/reports`, and SQL CTE filtering on feeds/counts).
6. **Concurrent Moderator Actions:** Serialized via `withPgTransaction()` row locking (`FOR UPDATE` in `subjects -> posts -> comments -> reports` order) + optional `expectedReportStatus` / `expectedModerationStatus` optimistic concurrency guard (`409` on mismatch), guaranteeing Moderator A and Moderator B cannot silently overwrite each other.
