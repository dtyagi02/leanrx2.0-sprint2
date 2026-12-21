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
  P7["Social Phase 7<br/>Moderation<br/>(Complete - P7.1 to P7.4)"]
  P8["Social Phase 8<br/>E2E & Final Acceptance<br/>(P8.1 Infra Complete - P8.2 to P8.4 Pending)"]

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
- **Backend Changes:** Comment/reply endpoints (`GET/POST /posts/:postId/comments`, `POST /comments/:commentId/replies`, `PATCH/DELETE /comments/:commentId`), 2-query batched replies, microsecond-exact `{ createdAt, id }` ascending pagination, original deleted-parent placeholder handling (later superseded in Phase 7 by placeholder-free thread hiding), concurrency-safe locking (`subjects -> discussion_posts -> discussion_comments`), enrollment & archive checks.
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

## Social Phase 7: Moderation, Visibility Enforcement & UI — **COMPLETE (P7.1–P7.4)**
- **Dependencies:** Social Phases 3–6.
- **Design Specifications (Phase 7.0):** [`SOCIAL_MODERATION_DESIGN.md`](./SOCIAL_MODERATION_DESIGN.md), [`SOCIAL_MODERATION_API_CONTRACTS.md`](./SOCIAL_MODERATION_API_CONTRACTS.md), [`SOCIAL_MODERATION_AUTHORIZATION_MATRIX.md`](./SOCIAL_MODERATION_AUTHORIZATION_MATRIX.md), [`SOCIAL_MODERATION_DATABASE_DESIGN.md`](./SOCIAL_MODERATION_DATABASE_DESIGN.md), [`SOCIAL_MODERATION_TEST_STRATEGY.md`](./SOCIAL_MODERATION_TEST_STRATEGY.md).
- **Phase 7.1 Database Changes (Complete):** Migration `0010_social_content_reports_and_moderation.sql` (single-moderator `users.can_moderate_social` + `chk_users_moderator_must_be_admin` + `uq_users_single_social_moderator`, moderation enums excluding purge, `discussion_posts`/`discussion_comments` moderation columns & terminal `REMOVED` trigger, `trg_comments_cascade_parent_removal`, `soft_delete_discussion_comment_thread()`, `content_reports` with partial open-report unique indexes, zero-FK append-only `moderation_audit_logs` + immutable/no-truncate triggers + `REVOKE`, and refined `ACTIVE` feed partial indexes).
- **Phase 7.2 Backend Changes (Complete):** `requireModerationCapability()` live auth guard, `assignSocialModerator.js` (`npm run social:assign-moderator`) controlled setup, `modules/social-moderation/` (`POST /api/social/reports`, `GET/PATCH /api/admin/moderation/reports*`, `PATCH /posts/:postId`, `PATCH /comments/:commentId`, `GET /audit-logs`), explicit-only report transitions with deterministic locks & rollback-safe atomic audit writes, SQL visibility enforcement across feeds/search/`postsCount`/`commentsCount`/likes/comments, and placeholder-free comment thread deletion/removal.
- **Phase 7.3 Frontend Changes (Complete):** Shared `moderationService` + `socialService.submitReport` + conditional `getAdminNavItems(user)` navigation guard, Student `ReportDialog.jsx` integrated in `PostCard.jsx` & `EditableCommentBody.jsx`, placeholder-free optimistic thread deletion in `socialSlice.js` + `CommentSection.jsx`, Admin `ModerationQueuePage.jsx`, `ReportDetailModal.jsx`, and read-only `ModerationAuditLogsView.jsx` gated by `role === 'ADMIN' && canModerateSocial === true`.
- **Phase 7.4 Hardening & Regression Verification (Complete):** Verified end-to-end moderation lifecycle (`PENDING -> UNDER_REVIEW -> RESOLVED_ACTION_TAKEN | DISMISSED`), content state machine (`ACTIVE | HIDDEN | REMOVED`), placeholder-free parent/reply thread deletion & audit snapshot preservation across `TRUNCATE ... CASCADE`, 3-identity RBAC + live `canModerateSocial` revocation, enrollment/archived-subject access boundaries, and closed hidden/removed reply probing (`404` before depth `400` check) plus SQL defense-in-depth `moderation_status = 'ACTIVE'` write guards (`social.phase7-4-moderation-hardening.test.js`, `26` backend files / `144` tests; `27` frontend files / `152` tests; `3` Vite builds; Playwright E2E deferred to Phase 8.1).
- **Out of Scope:** Subject purge (`Decision E`), auto-hide on report counts, auto-resolving reports on direct content moderation (`Decision C`), notifications/WebSockets, user-to-user blocking.

---

## Social Phase 8: Full Integration, Playwright E2E & Final Acceptance — **PHASE 8.1 COMPLETE (PHASES 8.2–8.4 PENDING)**
- **Dependencies:** Social Phases 2–7.
- **Stage 8.0 Reconciliation Artifacts (Complete):** [`SOCIAL_PHASE8_PREFLIGHT_REPORT.md`](./SOCIAL_PHASE8_PREFLIGHT_REPORT.md), [`SOCIAL_PHASE8_ACCEPTANCE_MATRIX.md`](./SOCIAL_PHASE8_ACCEPTANCE_MATRIX.md), [`SOCIAL_PHASE8_GAP_REGISTER.md`](./SOCIAL_PHASE8_GAP_REGISTER.md), [`SOCIAL_PHASE8_EXECUTION_PLAN.md`](./SOCIAL_PHASE8_EXECUTION_PLAN.md).
- **Stage 8.1 E2E Infrastructure & Fixtures (Complete + P8.1.1 Hardened):** Added `learnx-mfe/e2e/helpers/e2eInfra.mjs`, hardened `learnx-mfe/e2e/global-setup.mjs` (`resolveValidatedE2eEnvironment()` distinguishing absent default `learnx_test` from explicitly empty/whitespace/`learnx`/`*prod*` values, `SELECT current_database()`, `dist/` presence, JSON `/api/health/ready` + `remoteEntry.js` readiness, isolated `e2e_moderator` via `configureSocialModerator({ transfer: true, useTestDatabase: true })`, strict token-boundary `filterRunAuditLogs()` + cursor-paginated `fetchRunAuditLogsViaApi()`, `try/catch` startup cleanup), and verified `phase8-1-infra.spec.js` (`2/2`, `24.1s`) plus two consecutive full `test:e2e` runs (`8/8` passed in `49.9s` and `51.9s`).
- **Remaining Execution Stages:**
  - **Phase 8.2:** Real-browser Student social workflows E2E (`S1`–`S9`, `S13`: profiles, follows, subject discussions, comments/1-level replies, placeholder-free thread delete, pagination, session isolation).
  - **Phase 8.3:** Reporting & Moderation E2E (`S12`, `A3`, `A5`–`A9`: `ReportDialog`, designated moderator vs ordinary `ADMIN`, queue filters, report transitions, hide/restore/remove, read-only audit viewer).
  - **Phase 8.4:** Archival, privacy, GraphQL isolation, full DB/backend/frontend/build/Playwright regression gate, and documentation closure.
- **Acceptance Criteria:** Zero `CRITICAL`/`HIGH` gaps, 100% pass rates across backend integration, frontend unit/RTL, all 3 production builds, and full LMS + Social + Moderation Playwright E2E suites.
