# LearnX Social System — Test & Verification Strategy

Every subsequent social implementation phase (Phases 2–8) must satisfy backend integration tests (`learnx-api/tests/`, real PostgreSQL `learnx_test`), frontend RTL/Vitest tests (`learnx-mfe`), and full regression checks of existing LMS functionality.

---

## 1. Backend Integration & Security Test Suites (`learnx-api/tests/`)

1. **`social.phase2-profiles-follows.test.js`:**
   - Profile retrieval (`GET /me`, `GET /:studentId`) returning `bio`, immutable `username`, and live counts.
   - `PATCH /me` updating `name`/`bio`, rejecting `username`/`role`/`blocked` tampering (`400`), enforcing bio max length (`300`).
   - Follow/unfollow happy path, idempotent repeat calls, concurrent `Promise.all` follow/unfollow requests verifying exact row count and counts.
   - Self-follow rejection (`400`), non-student (`ADMIN`) or blocked target rejection (`404`), blocked caller rejection (`403`), `ADMIN` blocked on `/api/social/*` (`403`), cross-account protection (`followerId` always ignored).
   - Student search excluding `ADMIN` and `blocked = TRUE`, ordered deterministically `(LOWER(username), id)` with `{ sortKey, id }` cursor under concurrent registrations (zero duplicates/skips).
   - Followers/following `{ createdAt, id }` cursor determinism.

2. **`social.phase3-posts-and-subject-archival.test.js`:**
   - `GENERAL` post creation, edit, and soft delete by author (`author_id === req.user.pgId`).
   - `SUBJECT` post creation requiring valid existing subject (`404`) and eligible enrollment (`ENROLLED`, `IN_PROGRESS`, `COMPLETED`).
   - **Enrollment Isolation Matrix (`A`, `B`, `C`, `D`):**
     - `Student A` (`ENROLLED` in `Subject X`) & `Student D` (`COMPLETED` in `Subject X`) succeed (`201` / `200`).
     - `Student B` (unenrolled) and `Student C` (enrolled only in `Subject Y`) receive `403` on `GET ?feed=subject&subjectId=X`, `POST /posts`, `GET /posts/:postXId`, `PATCH /posts/:postXId`, and `DELETE /posts/:postXId` (including when testing an author whose enrollment is absent).
     - `ADMIN` calling `/api/social/posts*` receives `403` (cannot bypass via student endpoints).
   - **Subject Retention & Archival (Normal Lifecycle):**
     - `ON DELETE RESTRICT`: `DELETE /api/subjects/:id` still succeeds (`204`) when zero `discussion_posts` exist, and rejects (`409`) when discussions exist.
     - `PATCH /api/admin/subjects/:id/archive`: hides subject from `GET /api/subjects`, blocks new `POST /api/enrollments` (`409`), preserves all enrollments, posts, and discussion history, allows enrolled students `200` read, and rejects new posts/edits/deletes with `409`.
   - Verify `chk_posts_scope_subject` rejects mismatched `scope`/`subject_id` in SQL.

3. **`social.phase4-comments-replies.test.js`:**
   - Top-level comments (`POST /posts/:postId/comments`) and 1-level replies (`POST /comments/:commentId/replies`) on `GENERAL` & `SUBJECT` posts.
   - Reject reply-to-reply at **both** service layer (`400`) and direct SQL DB trigger (`trg_comments_enforce_single_reply_depth`, SQLSTATE `23514`).
   - Reject cross-post `parentCommentId` (`400` / `fk_comments_parent_same_post`), empty/whitespace body (`400` / `23514`), oversized body (`400` / `22001`), and `parent_comment_id` mutation on update (`23514`).
   - Enforce subject enrollment (`403` for `B` & `C`), archived subject read-only (`409` on create/reply/edit/delete), author-only edit/delete (`403`), `{ createdAt, id }` microsecond-exact ascending comment pagination in 2 batched comment queries (no N+1), and deleted parent `[deleted]` placeholder preservation without leaking deleted text.

4. **`social.phase5-post-likes.test.js`:**
   - Like/unlike idempotency (`200`, `PUT` / `DELETE /api/social/posts/:postId/like`), `likedByMe` accuracy, and DB PK `(post_id, user_id)` uniqueness (`pk_discussion_post_likes`) + `ON DELETE CASCADE` on post/user deletion.
   - Concurrent `Promise.all` likes yielding `likesCount === 1` without `500` errors, plus `pg_stat_activity` lock-wait serialization of concurrent subject archival vs like/unlike (`409`).
   - Unenrolled `B` & `C` rejected with `403` (no like counts/status leaked); archived subject writes return `409`.

5. **`social.phase6-feeds.test.js`:**
   - `general`, `following`, `subject`, and `author` feeds return deterministic `(created_at DESC, id DESC)` keyset pages with `{ createdAt, id }` cursor, verifying zero duplicate rows for unchanged records during traversal, soft-deletes not breaking cursor traversal, and a **late-committing transaction with an older `created_at`** appearing cleanly on subsequent pages if below the cursor without duplicating Page 1 rows.
   - Preserve orphaned posts (`author_id IS NULL`, `author: null`) on `general` and eligible `subject` feeds while excluding them and blocked/non-student authors from `following` and `author` feeds.
   - Verify `following` feed, `?q=` search (using `ESCAPE E'\\'` for literal `%`, `_`, and `\`), `author` feed, and profile `postsCount` exclude inaccessible `SUBJECT X` posts when viewed by unenrolled `Student B` or `Student C` (zero leakage in `items`, `postsCount`, `nextCursor`, or `hasNextPage`).
   - Query count / zero N+1 verification (`1` query for `general`/`following`, `2` queries for `subject`/`author`) and malformed cursor `400` / inactive or invalid `authorId` (`400`/`404`).

6. **`social.phase7-moderation-security.test.js`:**
   - Student reports post & comment (`201`, allowed even on archived subjects); duplicate open report (`409`); unenrolled reporting `Subject X` (`403`).
   - Content remains `ACTIVE` on report (no auto-hide); non-enrolled students cannot view hidden/deleted posts (`403` before `404`).
   - Students receive `403` on `/api/admin/moderation/*`; Admin accesses and moderates reported `Subject X` content without enrollment (`200`).
   - Hide (`HIDDEN`), Restore (`ACTIVE`), and terminal Remove (`REMOVED` -> `409` on restore) committed atomically with `moderation_audit_logs`.
   - **Audit Immutability & Zero-FK Integrity Tests:**
     - Direct SQL `UPDATE` and `DELETE` on `moderation_audit_logs` rejected at PostgreSQL level by `trg_moderation_audit_logs_immutable` (`42501`); verify `learnx_app` runtime DB role privilege boundaries (`SELECT, INSERT` only; no `UPDATE`, `DELETE`, or `TRUNCATE`).
     - Snapshots (`moderator_username_snapshot`, `target_author_username_snapshot`, `target_subject_name_snapshot`, `target_title_snapshot`, `target_body_snapshot`, `report_reason_snapshot`, `report_details_snapshot`) and plain external UUIDs (`moderator_external_id`, `post_external_id`, `comment_external_id`, `report_external_id`, `target_external_id`) remain intact and readable even after target posts, comments, reports, accounts, or purged subjects are deleted.
   - **Exceptional Subject Purge Tests (`POST /api/admin/subjects/:subjectId/purge`):**
     - Enforces Admin-only authorization (`401` unauthenticated, `403` for students), returns `404` for nonexistent subject, and rejects mismatched `confirmSubjectName` (`400`) or empty reason (`400`).
     - Atomically records `PURGE_SUBJECT` inside `moderation_audit_logs` with `target_subject_external_id`, `target_subject_name_snapshot`, and accurate `purge_counts` JSONB (`deletedPostsCount`, `deletedCommentsCount`, `deletedLikesCount`, `deletedReportsCount`) before removing associated social content and deleting the subject.
     - Proves purge succeeds cleanly **even when historical `moderation_audit_logs` already reference posts, comments, or reports inside the purged subject**, without triggering audit-log FK updates or colliding with `trg_moderation_audit_logs_immutable`.
     - Failure & rollback test: simulated failure mid-purge transaction rolls back both `PURGE_SUBJECT` audit insertion and content/subject deletions cleanly.
   - **Direct PostgreSQL `chk_mod_audit_purge_counts` Constraint Tests (SQL `INSERT` level, not application-only):**
     - Valid zero counts (`0` across all 4 keys) accepted for `PURGE_SUBJECT`.
     - Valid positive integer counts accepted for `PURGE_SUBJECT`.
     - Negative values (`-1`) rejected (`23514`).
     - Decimal values (`1.5`) rejected (`23514`).
     - String values (`"1"`) rejected cleanly without unhandled cast errors (`23514`).
     - Boolean values (`true` / `false`) rejected cleanly (`23514`).
     - JSON `null` values (`null`) rejected cleanly (`23514`).
     - Missing any of the four required keys (`deletedPostsCount`, `deletedCommentsCount`, `deletedLikesCount`, `deletedReportsCount`) rejected (`23514`).
     - SQL `NULL` rejected for `action = 'PURGE_SUBJECT'` (`23514`).
     - Non-`NULL` `purge_counts` rejected for non-purge actions (`HIDE_CONTENT`, `RESTORE_CONTENT`, `REMOVE_CONTENT`, `MARK_UNDER_REVIEW`, `DISMISS_REPORT`) (`23514`).
   - Standardized cursor pagination verified on `/api/admin/moderation/reports` and `/api/admin/moderation/audit-logs`.
   - XSS escaping, SQL injection safety, CSRF `Origin` enforcement, and `socialWriteLimiter` (`429`).

---

## 2. Frontend Unit & Component Tests (`learnx-mfe`, Vitest + RTL)

- `socialService.test.js` & `moderationService.test.js`
- `PostLikes.test.jsx` (optimistic like/unlike, rollback, duplicate click guard, cross-view sync, archived read-only) & `PostFeeds.test.jsx` / `socialSlice.test.js` (feed keys, following tab, debounced search, `FeedPagination`, profile `postsCount` sync after create/delete/cross-route delete, `resetSocialData` session isolation)
- `StudentProfilePage.test.jsx`, `CommunityFeedPage.test.jsx`, `SubjectDiscussionsPage.test.jsx` (including archived read-only notice & `403` gate), `PostDetailPage.test.jsx` (1-level reply enforcement & deleted parent tombstone), `ModerationQueuePage.test.jsx` + `SubjectsPage` archival fallback test.

---

## 3. Playwright Real-Browser E2E & LMS Regression Gate

- **E2E Social Journey (`learnx-mfe/e2e/social-e2e.spec.js`):**
  - Student A profile edit, General post, enrolled Subject X discussion, 1-level reply; Student B follow + Following feed isolation (sees General, blocked from Subject X), likes, comments, reports; Admin moderation queue Hide -> student invisibility check -> Restore -> Audit log check; Admin Subject Archival read-only check.
- **Mandatory Existing LMS Regression Check at Every Phase Gate:**
  - `npm --prefix learnx-api test` (`18/18` existing suites + new social suites)
  - `npm --prefix learnx-mfe run test:run` (`17/17` existing suites + new RTL suites)
  - `npm --prefix learnx-mfe run build` (`admin`, `student`, `host`)
  - `npm --prefix learnx-mfe run test:e2e`
