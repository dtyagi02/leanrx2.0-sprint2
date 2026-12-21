# LearnX Social Development — Phase 7 Moderation Test Strategy

**Status:** Phase 7.0 Planned Test Matrix (Not Implemented)

---

## 1. Backend Integration & Database Constraint Tests (`learnx-api/tests/social.phase7-moderation-security.test.js`)

1. **Report Creation, Validation & Abuse Rules:**
   - Students report active `GENERAL` & enrolled `SUBJECT` posts, top-level comments, and 1-level replies (`201`).
   - Archived subjects permit reporting active historical posts/comments (`201`).
   - Reject self-reports (`400`), soft-deleted targets (`404`), malformed UUIDs (`400`), invalid reason enum (`400`), > 1000-char details (`400`), and duplicate open reports (`409`).
   - Allow fresh report after prior report is `DISMISSED` or `RESOLVED_ACTION_TAKEN` on active/restored content (`201`).
   - Submitting reports leaves target `moderation_status = 'ACTIVE'` (no auto-hide).
   - Unenrolled `Student B` & wrong-subject `Student C` receive `403` on `SUBJECT` targets **even if soft-deleted or hidden** (zero content ID probing).
   - Blocked student receives `403`; `ADMIN` receives `403` on `/api/social/reports`.
2. **Moderator Authorization & State Lifecycle:**
   - `STUDENT` and `ADMIN` with `can_moderate_social = FALSE` receive `403` on `/api/admin/moderation/*` and `/purge`.
   - Authorized moderator reads `SUBJECT` reports without course enrollment (`200`), filters by `status`, `targetType`, `reason`, and `from`/`to` dates with `{ createdAt, id }` cursor pagination.
   - `HIDE_CONTENT` (`ACTIVE -> HIDDEN`) requires reason (`400` if blank), hides content from all student feeds (`general`, `following`, `subject`, `author`, `?q=`), direct `/posts/:id` (`404`), likes (`404`), comments (`404`), `postsCount`, and `commentsCount`.
   - Top-level `HIDDEN`/`REMOVED` comment with active 1-level replies renders sanitized placeholder in `GET .../comments` without leaking moderated text; parent hierarchy and active replies stay intact.
   - `RESTORE_CONTENT` (`HIDDEN -> ACTIVE`) requires reason and restores visibility across feeds and counts.
   - `REMOVE_CONTENT` (`ACTIVE|HIDDEN -> REMOVED`) is terminal: API returns `409` on restore AND PostgreSQL trigger `prevent_removed_content_reactivation` rejects SQL updates out of `'REMOVED'` (`23514`).
   - `DISMISS_REPORT` (`409` if already closed) leaves content `ACTIVE`.
3. **Concurrency & Audit Immutability:**
   - Concurrent moderator `PATCH` actions with `expectedModerationStatus` / closed-report races serialize via row locks (`FOR UPDATE`) and return `409` rather than silently overwriting.
   - `moderation_audit_logs` rejects direct SQL `UPDATE` and `DELETE` (`trg_moderation_audit_logs_immutable`, SQLSTATE `42501`).
   - Zero-FK survival: deleting user accounts or purging a subject leaves all historical audit snapshots (`moderator_username_snapshot`, `target_body_snapshot`, `target_subject_name_snapshot`, `purge_counts`) intact.
   - Direct SQL `INSERT` tests covering all 10 `chk_mod_audit_purge_counts` negative/positive cases (valid 0 & positive integers, `-1`, `1.5`, `"1"`, `true`, JSON `null`, missing keys, SQL `NULL` on purge, non-`NULL` on non-purge).
   - Exceptional `POST /api/admin/subjects/:subjectId/purge`: requires confirm name (`400` mismatch), writes `PURGE_SUBJECT` audit with exact counts (`discussion_post_likes` included), rolls back cleanly on simulated mid-transaction error.
   - `socialWriteLimiter` `429` verification on `/api/social/reports`.

---

## 2. Frontend RTL Tests (`learnx-mfe`)
- **`ReportDialog.jsx` (`PostDetailPage.test.jsx` / `CommunityAndDiscussions.test.jsx`):** Open report modal, validate reasons/details, submit `POST /api/social/reports`, verify `409` duplicate error handling and own-post self-report button hidden.
- **`ModerationQueuePage.test.jsx` (`apps/admin`):** Filter queue by status/type/reason/date, open detail modal, enforce mandatory reason before `Hide`/`Restore`/`Remove`/`Dismiss`, confirmation step on destructive `Remove`, render `403` permission-denied state when `!canModerateSocial`, display audit history and pagination, `ApiErrorState` / `EmptyState`.

---

## 3. Real-Browser Playwright E2E Journey (`learnx-mfe/e2e/learnx-e2e.spec.js`)
1. Enrolled Student reports an inappropriate post (`POST /api/social/reports`) — confirm post remains visible before moderation.
2. Authorized Moderator logs into Admin (`/admin/moderation`), inspects report across subject boundary, hides post (`Hide` with reason) -> student reloads Community/Profile/PostDetail verifying post is absent and `postsCount` decreased; unenrolled Student B still gets `403` on subject post URL.
3. Moderator restores hidden post -> student verifies visibility returns cleanly.
4. Moderator permanently removes a reported comment/post -> audit history retains snapshots cleanly while existing LMS flows and Phases 2–6 social tests remain green (`0` console/page/5xx errors).
