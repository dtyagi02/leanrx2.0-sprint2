# LearnX — Social Development Phase 8 Preflight Report

**Audit Date:** 2026-12-21  
**Baseline Branch / Commit:** `main` @ `7cecbe4e61db13dff3b2442495630964915ef74f` (`docs(social): complete phase 7.0 moderation design and audit`)  
**Scope:** Phase 8 Integration Readiness Audit & Acceptance Planning **ONLY** (no implementation, no migration changes).

---

## 1. Implementation & Verification Legend
- **Implemented & Verified:** Directly inspected in source/DB and executed cleanly during this preflight audit.
- **Reported Earlier (Superseded by Fresh Run):** Re-run cleanly during this audit; all test/build results below reflect **this audit's live executions**.
- **Not Implemented:** Scheduled for Phase 7 or Phase 8 (`moderation`, `0010`, dedicated `social-e2e.spec.js` moderation/Phases 2–4 flows).
- **Deferred:** Out of Phases 0–8 scope (notifications, WebSockets, AI auto-moderation).

---

## 2. Repository & Migration Baseline
- **Git History Confirmed:**
  - `3819ba6` — Phase 4 (`feat(social): implement comments and one-level replies`)
  - `c05573b` — Phase 5 (`feat(social): implement post likes and unlikes`)
  - `6a1a277` — Phase 6 (`feat(social): implement personalized feeds, search, and profile posts`)
  - `6a296f6` — Phase 6 pagination correction (`test(social): verify uncommitted late-commit pagination transaction`)
  - `7cecbe4` — Phase 7.0 design (`docs(social): complete phase 7.0 moderation design and audit`)
- **Working Tree:** Clean before preflight documentation additions.
- **Migrations (`0001`–`0009`):** Applied (`9`) and Pending (`0`) identically in both `learnx` and `learnx_test`.

---

## 3. Architecture & Cross-Layer Integration Findings

### A. Backend (`learnx-api`) — Implemented & Verified
- **Profiles & Follows (`socialProfile.*`, `socialFollow.*`, `0006`):**
  - Profile view/edit (`GET/PATCH /api/social/profiles/me`, `GET /:studentId`, `GET /search`), follow/unfollow idempotency (`ON CONFLICT DO NOTHING` / `DELETE`), follower/following `{ createdAt, id }` pagination, active-student-only & `!blocked` gating, and viewer-scoped `postsCount` all match spec.
- **Discussions & Subject Archival (`socialDiscussion.*`, `subject.*`, `0007`):**
  - `GENERAL` & `SUBJECT` posts, `assertSubjectDiscussionAccess()` checking `status IN ('ENROLLED', 'IN_PROGRESS', 'COMPLETED')`, deterministic PostgreSQL row locking (`FOR UPDATE` vs `FOR SHARE`) preventing archive-vs-write races, `ON DELETE RESTRICT` `409` on subject delete when discussions exist, and `200` archived read-only preservation.
- **Comments & 1-Level Replies (`socialComment.*`, `0008`):**
  - 2-query batched top-level + reply retrieval, microsecond UTC `{ createdAt, id }` cursor, `fk_comments_parent_same_post` + DB trigger `trg_comments_enforce_single_reply_depth` (`23514`), soft-deleted top-level placeholder `[deleted]` when active replies remain, omission of deleted childless comments/replies.
- **Post Likes (`socialDiscussion.*`, `0009`):**
  - Idempotent `PUT`/`DELETE /api/social/posts/:postId/like`, composite PK `(post_id, user_id)` (`pk_discussion_post_likes`), `ON DELETE CASCADE` on post/user deletion, hydrated `likesCount` & per-viewer `likedByMe` in `POST_SELECT`, archived subject `409` on mutations.
- **Feeds, Submit-Only Search & Keyset Pagination (`socialDiscussion.*`):**
  - `general`, `following`, `subject`, `author` feeds, `?q=` escaped via `escapeSqlLikePattern()` + `ESCAPE E'\\'`, `left join users` allowing `author_id IS NULL` (`author: null`) on `general`/`subject` while excluding `NULL`/blocked/`ADMIN` on `following`/`author`, `viewer_enrollments` applied inside `page_posts` **before** `LIMIT + 1`, microsecond UTC precision verified across uncommitted transaction + late-commit + soft-delete cases.
- **GraphQL Compatibility (`modules/graphql`):**
  - `studentWorkspace` enforces `STUDENT` & `!blocked`, omits `correctAnswer`/`explanation`, excludes `is_archived` subjects from catalog `subjects` while retaining enrolled archived subjects via `enrollments[].subject`. Zero conflicts with REST `/api/social/*` or Redux `socialSlice`.

### B. Authorization & Privacy Audit — Implemented & Verified
- `requireAuth` checks PostgreSQL live `blocked` and `tokenVersion` on every request (`403` + clears cookie if blocked).
- `requireRole(ROLES.STUDENT)` blocks `ADMIN` from all `/api/social/*` routes (`403`).
- `SUBJECT`-scoped single-resource lookups verify `assertSubjectDiscussionAccess` (`403`) **before** deleted/visibility `404` checks, preventing content-ID probing.
- Cross-subject feeds (`following`, `author`, `?q=`) and profile `postsCount` filter `viewer_enrollments` in SQL before `LIMIT + 1`, preventing leakage through `items`, `postsCount`, `hasNextPage`, or `nextCursor`.

### C. Database Integrity Audit — Implemented & Verified (`db_integrity_audit.mjs`)
Read-only inspection of `learnx` and `learnx_test`:
- **Parity:** `17` tables, `17` triggers, `227` constraints, and `71` indexes match identically (`TABLES_MATCH: true`, `TRIGGERS_MATCH: true`, `CONSTRAINTS_MATCH: true`, `INDEXES_MATCH: true`).
- **Consistency Checks (`0` anomalies across both DBs):** `0` subject posts missing `subject_id`, `0` general posts with `subject_id`, `0` nested replies deeper than 1 level, `0` self-follows, `0` inconsistent `subjects.is_archived` / `archived_at` pairs.

### D. Frontend MFE Integration — Implemented & Verified
- **Student MFE (`apps/student`):** Separate Redux slices (`studentData` for LMS GraphQL + `social` for feeds, `profilesByKey`, comments, optimistic like state), `resetSocialData()` dispatched on logout/unauthenticated/`role !== 'STUDENT'` in `StudentApp.jsx`, Community General/Following tabs, submit-only search, `FeedPagination`, `LikeButton`, `CommentSection`, `StudentProfilePage` (own posts + `Find Students`; peer posts without `Find Students`), `SubjectDiscussionsPage`, `PostDetailPage`, and `SubjectTopicsPage` `Course Discussions` link.
- **Admin MFE (`apps/admin`):** LMS routes (`Overview`, `Subjects` with archival/409 modal, `Students` block/unblock, `Reports` curriculum analytics) preserved cleanly with zero premature Phase 7 moderation routes or UI.
- **Host MFE (`apps/host`):** React Router 7 lazy Module Federation remotes (`admin/AdminApp` `:5001`, `student/StudentApp` `:5002`), singleton shared `react`, `react-dom`, `react-router-dom`, `react-redux`, wrapped in `RemoteErrorBoundary`.

---

## 4. Fresh Test, Build & E2E Evidence (Executed During Audit)

| Check | Command | Outcome | Notes |
|---|---|---|---|
| **Frontend Unit/RTL** | `npm --prefix learnx-mfe run test:run` | **24/24 files, 138/138 tests passed** (`74.12s`) | Covers Shared, Host, Admin, and Student MFEs (Phases 0–6). |
| **Production Builds** | `npm --prefix learnx-mfe run build` | **3/3 builds succeeded** (`admin` `8.66s`, `student` `9.28s`, `host` `9.39s`) | Module Federation `remoteEntry.js` assets generated cleanly. |
| **Backend Integration** | `npm --prefix learnx-api test` | **23/23 files, 130/130 tests passed** (`136.42s`) | Real PostgreSQL `learnx_test` suite; includes uncommitted late-commit tx pagination test (`5/5` in `social.phase6-feeds.test.js`). |
| **Playwright E2E** | `npm --prefix learnx-mfe run test:e2e` | **6/6 scenarios passed** (`48.7s`) | Real Chrome against production builds (`5000`, `5001`, `5002`, `8080`), 0 page/server errors. |

**E2E Coverage Gaps Identified (Deferred to Phase 8 / Post-Phase 7):**
- Current Playwright suite (`6` tests) covers LMS core + Social Phase 5 likes + Social Phase 6 Community tabs/search/profile posts.
- Dedicated real-browser E2E coverage is **missing** for Phase 2 profile edit/follower lists, Phase 3 Course Discussions & Admin UI archival toggle -> read-only notice, Phase 4 comments/1-level replies/`[deleted]` placeholder, Phase 6 multi-page browser pagination/blocked student E2E isolation, and all Phase 7 moderation flows (not implemented yet).

---

## 5. Readiness Verdict

- **Ready for Phase 7 Implementation?** **YES** — Baseline Phases 0–6 are verified green across code, DB parity, backend/frontend suites, builds, and E2E, and Phase 7.0 design specs (`7cecbe4`) are frozen awaiting approval of open product decisions.
- **Ready for Formal Phase 8 Execution?** **NO (Blocked on Phase 7)** — Phase 7 moderation (`0010`, backend reporting/moderation/audit/purge, Student `ReportDialog`, Admin `ModerationQueuePage`) is not implemented yet, and the Phase 8 Playwright suite requires those scenarios plus missing Phases 2–4 E2E journeys.
