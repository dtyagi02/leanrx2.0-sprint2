# LearnX Social System — Phase Roadmap

```mermaid
flowchart LR
  P0["Social Phase 0<br/>LMS Verification<br/>(Complete)"]
  P1["Social Phase 1 / 1.1<br/>Architecture & Revisions<br/>(Complete)"]
  P2["Social Phase 2<br/>Profiles & Follows<br/>(Complete - 0006)"]
  P3["Social Phase 3<br/>Posts, Discussions & Archival<br/>(Complete - 0007)"]
  P4["Social Phase 4<br/>Comments & 1-Level Replies<br/>(Complete - 0008)"]
  P5["Social Phase 5<br/>Post Likes<br/>(Complete - 0009)"]
  P6["Social Phase 6<br/>Personalized Feeds & Search<br/>(Complete)"]
  P7["Social Phase 7<br/>Moderation, Immutability & Hardening<br/>(Phase 7.0 Design Complete - 0010 Planned)"]
  P8["Social Phase 8<br/>E2E & Final Acceptance<br/>(Preflight Complete - Blocked on P7)"]

  P0 --> P1 --> P2 --> P3 --> P4 --> P5 --> P6 --> P7 --> P8
```

---

## Social Phase 0: Existing LMS Verification & Stabilization — **COMPLETE**
- Verified PostgreSQL `0001`–`0005`, backend `18/18` suites (`96` tests), frontend `17/17` suites (`108` tests), all 3 production builds, Playwright E2E `4/4`, and `npm run dev` startup across `/`, `/student`, `/admin`.

## Social Phase 1 & 1.1: Architecture, Database Design & Corrections — **COMPLETE**
- Delivered and aligned all 8 architecture documents under `docs/architecture/social/` (retaining subject discussion history via `ON DELETE RESTRICT` + subject archival, explicit enrollment status filtering everywhere, immutable DB-enforced moderation audit logs, standardized keyset pagination, and strict `/api/social/*` vs `/api/admin/*` separation).

---

## Social Phase 2: Student Profiles & Follows — **COMPLETE**
- **Dependencies:** Social Phase 1.1 approval.
- **Database Changes:** Migration `0006_social_profiles_and_follows.sql` (`users.bio`, `idx_users_active_students_search_keyset`, `student_follows` + indexes).
- **Backend Changes:** Shared `validateUuidParam`; `identity` profile endpoints (`GET/PATCH /me`, `GET /search` with `{ sortKey, id }` cursor, `GET /:studentId` restricted to `STUDENT`); `modules/social-follows/` (`POST/DELETE /:studentId`, `GET .../followers`, `GET .../following` with `{ createdAt, id }` cursor).
- **Frontend Changes:** `socialService.js` (profile/follow APIs), `StudentProfilePage.jsx`, `StudentProfileHeader.jsx`, `FollowButton.jsx`, `FollowConnectionsPage.jsx`, `Profile` nav item & routes in `StudentApp.jsx`.
- **Test Requirements:** `social.phase2-profiles-follows.test.js` + RTL tests + full LMS regression.
- **Acceptance Criteria:** Students edit `name`/`bio`, search active students deterministically, follow/unfollow concurrently without duplicates, and Admins receive `403` on `/api/social/*`.
- **Out of Scope:** Posts, comments, likes, feeds, moderation, avatars, user-to-user blocking.

---

## Social Phase 3: Community Posts, Course Discussions & Subject Archival — **COMPLETE**
- **Dependencies:** Social Phase 2.
- **Database Changes:** Migration `0007_social_discussion_posts.sql` (`subjects.is_archived` & `archived_at` + active catalog partial index, `discussion_scope`, `discussion_posts` with `subject_id ON DELETE RESTRICT`, partial feed indexes, `set_updated_at` trigger).
- **Backend Changes:** `modules/social-discussions/` post slice (`POST/GET /api/social/posts`, `GET/PATCH/DELETE /api/social/posts/:postId`), unified `assertSubjectDiscussionAccess()` enforcing `status IN ('ENROLLED', 'IN_PROGRESS', 'COMPLETED')` on all post read/edit/delete operations and `409` on archived writes; `subjects` archival (`PATCH /api/admin/subjects/:id/archive`), `409` guard on `DELETE /api/subjects/:id` when discussions exist, public catalog filtering `is_archived = FALSE`, and `POST /api/enrollments` archived rejection.
- **Frontend Changes:** `socialSlice.js` base post state, `CommunityFeedPage.jsx`, `SubjectDiscussionsPage.jsx` (read-only notice when archived), `PostCard.jsx`, `PostComposer.jsx`, `PostDetailPage.jsx`, Admin `SubjectsPage` archival flow.
- **Test Requirements:** `social.phase3-posts-and-subject-archival.test.js` + RTL tests + LMS regression.
- **Acceptance Criteria:** Subject discussions preserve history on archival, non-enrolled students get `403` on all `SUBJECT` post operations (including `DELETE`), and existing LMS `DELETE /api/subjects/:id` still passes when zero discussions exist.
- **Out of Scope:** Comments/replies, likes, following feed, moderation, and exceptional subject purge (`POST /api/admin/subjects/:subjectId/purge` and all purge tests belong strictly to Social Phase 7 alongside `moderation_audit_logs` in migration `0010`).

---

## Social Phase 4: Comments & 1-Level Replies — **COMPLETE**
- **Dependencies:** Social Phase 3.
- **Database Changes:** Migration `0008_social_comments_and_replies.sql` (`discussion_comments`, `fk_comments_parent_same_post`, `trg_comments_enforce_single_reply_depth` trigger, `trg_discussion_comments_set_updated_at`, indexes).
- **Backend Changes:** Comment/reply endpoints (`GET/POST /posts/:postId/comments`, `POST /comments/:commentId/replies`, `PATCH/DELETE /comments/:commentId`), 2-query batched replies, microsecond-exact `{ createdAt, id }` ascending pagination, deleted-parent `[deleted]` placeholder handling, concurrency-safe locking (`subjects -> discussion_posts -> discussion_comments`), enrollment & archive checks.
- **Frontend Changes:** `CommentSection.jsx`, `CommentItem.jsx`, `ReplyList.jsx`, `EditableCommentBody.jsx` on `PostDetailPage.jsx`, optimistic edit/delete rollback in `socialSlice.js`.
- **Test Requirements:** `social.phase4-comments-replies.test.js` + RTL `PostDetailPage.test.jsx` + LMS regression.
- **Acceptance Criteria:** Top-level comments & 1-level replies work; reply-to-reply fails at both API (`400`) and DB trigger level (`23514`); archived subjects reject mutations (`409`).
- **Out of Scope:** Likes, following feed, moderation.

---

## Social Phase 5: Post Likes — **COMPLETE**
- **Dependencies:** Social Phase 4.
- **Database Changes:** Migration `0009_social_post_likes.sql` (`discussion_post_likes` composite PK `pk_discussion_post_likes` + `idx_discussion_post_likes_user_post`).
- **Backend Changes:** `PUT/DELETE /api/social/posts/:postId/like`, correlated single-query feed & detail hydration (`likesCount`, `likedByMe`), enrollment & archive checks inside `withPgTransaction()` (`403`/`404`/`409`), idempotent duplicate click handling.
- **Frontend Changes:** `LikeButton.jsx`, `socialService.likePost`/`unlikePost`, optimistic `togglePostLikeThunk` + double-click `condition` guard + rollback & cross-view sync in `socialSlice.js`.
- **Test Requirements:** `social.phase5-post-likes.test.js` + `PostLikes.test.jsx` + `socialService.test.js` + Playwright Phase 5 E2E + LMS regression.
- **Acceptance Criteria:** Idempotent, race-safe likes with zero metadata leakage to unenrolled callers.
- **Out of Scope:** Comment likes, following feed, moderation.

---

## Social Phase 6: Personalized Feeds, Discovery & Standardized Pagination — **COMPLETE**
- **Dependencies:** Social Phases 2–5.
- **Database Changes:** None added (reuses `0001`–`0009` indexes: `idx_posts_general_feed`, `idx_posts_subject_feed`, `idx_posts_author_feed`, `student_follows_pkey`, `idx_student_follows_follower_created`, `idx_enrollments_student_status`).
- **Backend Changes:** Full `GET /api/social/posts` (`general`, `following`, `subject`, `author`, submit-only `?q=` using `ESCAPE E'\\'`), standardized `{ createdAt, id }` microsecond-precision cursor validation, explicit `status IN ('ENROLLED', 'IN_PROGRESS', 'COMPLETED')` inside `viewer_enrollments` CTEs, orphaned-author rules (`author_id IS NULL` preserved in `general`/`subject`, excluded in `following`/`author`), and viewer-scoped profile `postsCount`.
- **Frontend Changes:** `CommunityFeedPage.jsx` General/Following tabs + submit-only search (`Enter`/`Search`/`Clear`, reset on tab switch), `StudentProfilePage.jsx` own/peer author posts (`Find Students` preserved on own profile only), `FeedPagination.jsx`, `socialSlice.js` (`feedKeyFor`, `profilesByKey` `postsCount` sync across create/delete, `invalidateFollowingFeeds`, `resetSocialData` session isolation).
- **Test Requirements:** `social.phase6-feeds.test.js` + `PostFeeds.test.jsx` + `StudentProfilePage.test.jsx` + `socialService.test.js` + Playwright Phase 6 E2E + LMS regression.
- **Acceptance Criteria:** Zero duplicate rows for unchanged records across keyset traversal, zero N+1 queries, zero restricted `SUBJECT` leakage in `following`/search/author/profile counts, verified via populated `EXPLAIN (ANALYZE, BUFFERS)`.
- **Out of Scope:** Moderation & reporting.

---

## Social Phase 7: Moderation, Audit Immutability, Purge & Hardening — **PHASE 7.0 DESIGN COMPLETE (IMPLEMENTATION PENDING APPROVAL)**
- **Dependencies:** Social Phases 3–6.
- **Design Specifications (Phase 7.0):** [`SOCIAL_MODERATION_DESIGN.md`](./SOCIAL_MODERATION_DESIGN.md), [`SOCIAL_MODERATION_API_CONTRACTS.md`](./SOCIAL_MODERATION_API_CONTRACTS.md), [`SOCIAL_MODERATION_AUTHORIZATION_MATRIX.md`](./SOCIAL_MODERATION_AUTHORIZATION_MATRIX.md), [`SOCIAL_MODERATION_DATABASE_DESIGN.md`](./SOCIAL_MODERATION_DATABASE_DESIGN.md), [`SOCIAL_MODERATION_TEST_STRATEGY.md`](./SOCIAL_MODERATION_TEST_STRATEGY.md).
- **Planned Database Changes:** Migration `0010_social_content_reports_and_moderation.sql` (not yet created: `users.can_moderate_social` capability flag, moderation enums, post/comment moderation columns + DB trigger blocking reactivation from `REMOVED`, `content_reports` with partial open-report unique indexes, zero-FK `moderation_audit_logs` with full snapshots, `purge_counts` JSONB including `discussion_post_likes`, and `trg_moderation_audit_logs_immutable` trigger, plus updated partial feed indexes).
- **Planned Backend Changes:** `modules/social-moderation/` (`POST /api/social/reports` permitted even on archived subjects, blocking self-reports with `400`; `/api/admin/moderation/*` gated by `ADMIN` + `can_moderate_social`, filtering by `status`/`targetType`/`reason`/`from`/`to`, optimistic `expectedReportStatus`/`expectedModerationStatus` concurrency checks, atomic audit logs with `{ createdAt, id }` cursors), exceptional `POST /api/admin/subjects/:subjectId/purge`.
- **Planned Frontend Changes:** `ReportDialog.jsx`, `moderationService.js`, Admin `ModerationQueuePage.jsx` + `Moderation` nav link + audit log viewer + `SubjectsPage` purge confirmation modal.
- **Planned Test Requirements:** `social.phase7-moderation-security.test.js` (including reporting, Admin/moderator capability guard, audit-log immutability, zero-FK survival after entity deletion, `chk_mod_audit_purge_counts` SQL tests, and `POST /api/admin/subjects/:subjectId/purge`) + RTL `ModerationQueuePage.test.jsx` + Playwright moderation E2E + LMS regression.
- **Acceptance Criteria:** Authorized moderators moderate reported content without enrollment, `moderation_audit_logs` rejects `UPDATE`/`DELETE` at DB trigger level (`42501`), hidden/removed content is excluded from feeds/search/`postsCount`/`commentsCount`, and exceptional subject purge preserves all audit snapshots and counts cleanly.
- **Out of Scope:** Auto-hide on student report counts, notifications/WebSockets, user-to-user blocking.

---

## Social Phase 8: Full Integration, Playwright E2E & Final Acceptance — **PREFLIGHT COMPLETE (BLOCKED ON PHASE 7)**
- **Dependencies:** Social Phases 2–7.
- **Preflight Artifacts:** [`SOCIAL_PHASE8_PREFLIGHT_REPORT.md`](./SOCIAL_PHASE8_PREFLIGHT_REPORT.md), [`SOCIAL_PHASE8_ACCEPTANCE_MATRIX.md`](./SOCIAL_PHASE8_ACCEPTANCE_MATRIX.md), [`SOCIAL_PHASE8_GAP_REGISTER.md`](./SOCIAL_PHASE8_GAP_REGISTER.md), [`SOCIAL_PHASE8_EXECUTION_PLAN.md`](./SOCIAL_PHASE8_EXECUTION_PLAN.md).
- **Scope:** End-to-end verification across Host, Student, Admin MFEs, Express API, and PostgreSQL (`0001`–`0010`), query plan (`EXPLAIN ANALYZE`) validation, documentation alignment (`API_DOCUMENTATION.md`, `ARCHITECTURE.md`, `TESTING.md`), and production builds.
- **Test Requirements:** Full backend Vitest, full frontend Vitest, all 3 Vite builds, existing LMS Playwright E2E + expanded social E2E acceptance suite covering `S1`–`S15`, `A1`–`A10`, `X1`–`X8`.
- **Acceptance Criteria:** Zero regressions in LMS workflows, zero `CRITICAL`/`HIGH` gaps, and zero console/page/5xx errors across all student and admin E2E journeys.
