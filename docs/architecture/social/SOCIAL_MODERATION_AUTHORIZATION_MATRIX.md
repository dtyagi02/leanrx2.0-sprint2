# LearnX Social Development — Phase 7 Moderation Authorization Matrix

**Status:** Phase 7 Complete (P7.2–P7.4 Verified — Single Designated Social Moderator Policy & Live Capability Enforcement)

---

## 1. Moderator Privilege Separation & Assignment Procedure

### Implemented Baseline (`0002`, `0010`, `authMiddleware.js`, `admin.routes.js`)
- `users.role` is strictly `ENUM ('STUDENT', 'ADMIN')`. All accounts default to `can_moderate_social = FALSE` (`0010`), preventing arbitrary promotion of existing `ADMIN`s.
- Database constraints (`chk_users_moderator_must_be_admin` and partial unique index `uq_users_single_social_moderator`) guarantee at most **one** non-blocked `ADMIN` holds `can_moderate_social = TRUE`, and no `STUDENT` can ever receive moderation rights.
- Existing LMS admin endpoints (`/api/admin/students`, `/api/admin/subjects`, `/api/admin/reports`) enforce `requireAuth` + `requireRole(ROLES.ADMIN)`.
- Existing social endpoints (`/api/social/*`) enforce `requireAuth` + `requireRole(ROLES.STUDENT)` — both plain `ADMIN` and the designated moderator receive `403`.

### Live Moderation Guard (`requireModerationCapability()`)
- Applied on all `/api/admin/moderation/*` routes after `requireAuth`.
- Evaluates live PostgreSQL state loaded on every request by `requireAuth`: rejects unauthenticated (`401`), blocked (`403` + cookie cleared), `STUDENT` (`403`), and any `ADMIN` with `can_moderate_social = FALSE` (`403 Insufficient moderation permissions`).
- Permission revocations, transfers, and user blocks take effect immediately without waiting for JWT expiration.

### Controlled Administrative Moderator Assignment
Moderation privileges cannot be assigned via HTTP APIs or hardcoded usernames/UUIDs:
```powershell
# Assign single designated moderator (fails cleanly if target is not active ADMIN or if another moderator exists)
npm --prefix learnx-api run social:assign-moderator -- --username <admin_username>

# Explicitly transfer moderation rights to a different active ADMIN in one atomic transaction
npm --prefix learnx-api run social:assign-moderator -- --username <new_admin_username> --transfer

# Revoke moderation rights
npm --prefix learnx-api run social:assign-moderator -- --username <admin_username> --revoke
```
Or via controlled SQL inside `BEGIN; ... COMMIT;` after verifying `role = 'ADMIN' AND blocked = FALSE` and clearing any prior moderator (`SET can_moderate_social = FALSE`) before enabling the designated account.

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

---

## 3. Edge-Case & Abuse-Prevention Behavior

1. **Blocked Students:** `requireAuth` rejects immediately (`403`, clears cookie); cannot submit reports, read feeds, or trigger duplicate report probes.
2. **Deleted Users (`users` row deleted or `author_id = NULL`):** Active `GENERAL`/eligible `SUBJECT` posts remain reportable by other eligible students (`author: null`); audit logs retain `target_author_external_id` and `target_author_username_snapshot` cleanly without FKs.
3. **Deleted Content (`deleted_at IS NOT NULL`) & Comment Threads:** Students receive `404` on `/api/social/reports` (checked **after** `SUBJECT` enrollment `403` so unenrolled users cannot enumerate IDs). Under Phase 7 approved policy, author soft-deletion (`soft_delete_discussion_comment_thread`) and moderator permanent removal (`trg_comments_cascade_parent_removal`) cascade through reply threads and hide entire comment threads without `[deleted]` or `[removed]` placeholders while retaining DB records for moderation audit (`GET /api/admin/moderation/reports/:reportId` and `/audit-logs`).
4. **Archived Subjects (`is_archived = TRUE`):** Enrolled students keep `200` read and `201` reporting access; new posts/comments/replies/likes still fail `409`. Subject archival remains the sole retirement workflow (no subject purge endpoint). Moderators can hide/remove/restore or review reports regardless of subject archival status.
5. **Unenrolled Students:** Never receive report existence, target title/body, or count discrepancies on `SUBJECT` posts (`403` before `404` on `/posts/:id`, `/comments`, `/like`, `/reports`, and SQL CTE filtering on feeds/counts).
6. **Concurrent Moderator Actions & Privilege Escalation Protection:** Serialized via `withPgTransaction()` row locking (`FOR UPDATE` in `subjects -> posts -> comments -> reports` order) + optional `expectedReportStatus` / `expectedModerationStatus` optimistic concurrency guard (`409` on mismatch), guaranteeing Moderator A and Moderator B cannot silently overwrite each other. Phase 7.4 regression tests (`social.phase7-4-moderation-hardening.test.js`) verify that client registration/profile payloads and headers cannot escalate `role` or `canModerateSocial`, live mid-session revocation immediately takes effect (`403`), and reply-depth checks cannot be used to probe hidden or removed comment threads (`404`).
