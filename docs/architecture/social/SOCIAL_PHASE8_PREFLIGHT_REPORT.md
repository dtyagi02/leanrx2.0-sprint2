# LearnX — Social Development Phase 8.0 Reconciliation & Preflight Report

**Reconciliation Date:** 2026-12-22  
**Repository Baseline:** `main` @ `826b0464e619aabe2c7afbf582bb88f23125e34d` (`feat(social): implement frontend moderation workflows`)  
**Phase Scope:** Phase 8.0 Documentation Reconciliation & E2E Readiness Audit **ONLY** (zero application code, test, or schema changes).

---

## 1. Repository & Implementation Baseline

Phase 7 (`7.1`, `7.2`, `7.3`) is **implemented and committed on `main`**:
- `82f8a1f` — **Phase 7.1:** PostgreSQL migration `0010_social_content_reports_and_moderation.sql` + `social.phase7-1-moderation-db.test.js` (`7/7` DB integrity tests).
- `0795ece` — **Phase 7.2:** Backend `social-moderation` module, `requireModerationCapability()`, `assignSocialModerator.js`, SQL visibility enforcement across feeds/search/`postsCount`/`commentsCount`/likes/comments, placeholder-free comment thread deletion (`soft_delete_discussion_comment_thread`), and `social.phase7-2-moderation-api.test.js` (`4/4` integration test suites).
- `826b046` — **Phase 7.3:** Shared `moderationService.js`, `socialService.submitReport`, `getAdminNavItems()`, Student `ReportDialog.jsx` integrated into `PostCard.jsx` & `EditableCommentBody.jsx`, placeholder-free comment deletion in `socialSlice.js` / `CommentSection.jsx`, Admin `ModerationQueuePage.jsx`, `ReportDetailModal.jsx`, `ModerationAuditLogsView.jsx`, plus RTL/service tests and 3 Vite builds.
- **Working Tree Before Phase 8.0 Docs:** Clean. Both `learnx` and `learnx_test` have `0001`–`0010` applied (`Pending (0)`).

---

## 2. Reconciled Product Decisions (Authoritative for Phase 8)

1. **Single Designated Moderator:** Exactly one active `ADMIN` holds `can_moderate_social = TRUE` (enforced by `chk_users_moderator_must_be_admin` and partial unique index `uq_users_single_social_moderator`). Other `ADMIN`s retain curriculum/student LMS routes only and receive `403` on `/api/admin/moderation/*` and hidden nav/route denial in Admin MFE. Designated moderators remain `403` on student `/api/social/*`. Backend `requireAuth` + `requireModerationCapability()` reads PostgreSQL live on every request and is authoritative over frontend route guards.
2. **Explicit Report Lifecycle Only:** Supported transitions are `PENDING -> UNDER_REVIEW | DISMISSED | RESOLVED_ACTION_TAKEN` and `UNDER_REVIEW -> DISMISSED | RESOLVED_ACTION_TAKEN`. Direct content moderation (`PATCH /api/admin/moderation/posts/:postId` or `/comments/:commentId`) **never** resolves open reports automatically.
3. **Content Moderation States:** Actions are `HIDE_CONTENT`, `RESTORE_CONTENT`, `REMOVE_CONTENT` (`ACTIVE <-> HIDDEN`, `ACTIVE | HIDDEN -> REMOVED`). `REMOVED` is terminal (`prevent_removed_content_reactivation` trigger + `409` API guard + no restore controls in UI).
4. **Placeholder-Free Comment Thread Deletion:** Author soft-deletion (`soft_delete_discussion_comment_thread`) and moderator `REMOVE_CONTENT` (`trg_comments_cascade_parent_removal`) mark child replies cleanly while hiding entire threads from student reads without synthetic text placeholders. Original rows and bodies stay in PostgreSQL for audit & investigation.
5. **Subject Archival Only:** Subject archival (`PATCH /api/admin/subjects/:id/archive`) is the sole subject retirement workflow. Permanent subject deletion/purging, purge counters, and purge actions do **not** exist in schema, API, or UI. Archived subjects remain readable (`200`) and reportable (`201`) to eligible enrolled students while blocking post/comment/reply/like writes (`409`).

---

## 3. Source-Verified Coverage Snapshot

### Unit, Integration & Build Evidence (Verified on Current Code)
| Layer | Command | Latest Verified Result | Notes |
|---|---|---|---|
| **Backend Complete Suite** | `npm --prefix learnx-api test` | **25/25 files, 141/141 tests passed** (`303.63s`, Phase 7.2 baseline) | Verified against real PostgreSQL `learnx_test` (`0001`–`0010`) |
| **Backend Social Regression** | `npm --prefix learnx-api test -- tests/social.phase2...social.phase7-2...` | **7/7 files, 45/45 tests passed** (`133.66s`, post-Phase 7.3) | Confirms Phases 2–7.2 social & moderation suites green after Phase 7.3 |
| **Frontend Unit / RTL Suite** | `npm --prefix learnx-mfe run test:run` | **27/27 files, 152/152 tests passed** (`118.95s`, Phase 7.3) | Shared (`socialService` `8/8`, `moderationService` `3/3`), Host, Student (`ReportDialog` `3/3`), Admin (`ModerationQueuePage` `7/7`) |
| **Production Builds** | `npm --prefix learnx-mfe run build` | **3/3 builds succeeded** (`admin` `18.83s`, `student` `16.55s`, `host` `15.44s`) | Generates federated `dist/` bundles & `remoteEntry.js` |

### Existing Playwright E2E Suite (`learnx-mfe/e2e/learnx-e2e.spec.js`)
- Contains **6 serial scenarios** last executed cleanly **prior to Phase 7.1** (`6/6 passed` on Phase 6 baseline):
  1. `Scenario A & D` — Host catalog, registration, enrollment, topic completion, server-graded quiz, GraphQL question sanitization, logout, 404 routes.
  2. `Scenario B` — Unenrolled restriction (`403`), duplicate enrollment (`409`), cross-student IDOR (`403`), student-to-admin RBAC denial.
  3. `Scenario C` — Admin MF loading (`:5001`), Subject/Topic/Question/Resource CRUD, Student Detail, live Block/Unblock session revocation, Reports, Admin 404.
  4. `Social Phase 5` — Post creation, feed/detail like toggle, reload persistence, unlike sync.
  5. `Social Phase 6` — Community General/Following tabs, submit-only search, student discovery, follow button, own/peer profile posts, post delete `postsCount` update.
  6. `Phase 6D Error Handling` — Course 404 and offline `ApiErrorState`.
- **Important:** `test:e2e` has **not yet re-run** since Phases 7.1–7.3 landed, and no Playwright scenarios exist yet for Phase 2 profile edits/follower lists, Phase 3 subject discussions/archival, Phase 4 comment/reply threads, Phase 7 moderation workflows, or non-moderator admin restrictions.

---

## 4. E2E Infrastructure Findings (`playwright.config.js` & `global-setup.mjs`)

1. **Test Database & Isolation:** `global-setup.mjs` sets `NODE_ENV=test` / `PG_TEST_DATABASE=learnx_test`, applies `0001`–`0010`, runs `TRUNCATE TABLE ... subjects, users RESTART IDENTITY CASCADE`, seeds demo `admin` and `student` (`SEED_DEMO_ACCOUNTS=true`), seeds curriculum, starts Express on `:8080`, and spawns Vite preview servers on `:5001` (`admin`), `:5002` (`student`), and `:5000` (`host`) with `workers: 1` and `fullyParallel: false`.
2. **Designated Moderator Missing in `global-setup.mjs`:** Because migration `0010` defaults `can_moderate_social` to `FALSE`, seeded `admin` is a **non-moderator `ADMIN`**. `global-setup.mjs` does **not** currently provision a designated social moderator account via `configureSocialModerator()`. Phase 8.1 must keep seeded `admin` as a non-moderator and provision one dedicated E2E moderator `ADMIN` in `learnx_test` only.
3. **Immutable Audit Log Retention Across Runs:** `moderation_audit_logs` declares zero foreign keys and rejects `UPDATE`/`DELETE`/`TRUNCATE` (`42501`). Therefore `TRUNCATE ... users CASCADE` leaves prior runs' `moderation_audit_logs` rows intact. Phase 8 E2E assertions must isolate by unique per-run identifiers and compare against a captured baseline rather than assuming an empty `moderation_audit_logs` table.
4. **Module Federation Runtime & Chrome:** `playwright.config.js` uses system Chrome (`channel: 'chrome'`, headless) loading `http://localhost:5000` plus federated remotes on `:5001` and `:5002`. Vite builds alone do not prove live Module Federation runtime wiring until Playwright loads both updated remotes (`AdminApp` `/admin/moderation` and `StudentApp` `ReportDialog`).

---

## 5. Readiness Verdict

- **Ready for Phase 8.1 (E2E Infrastructure & Test Implementation)?** **YES — Implementation Complete, E2E Execution Pending.**
- **Ready to Mark Phase 8 Accepted or Release-Ready?** **NO.** Formal Phase 8 remains **incomplete** until Phases `8.1`–`8.4` implement and execute full browser E2E acceptance, fresh regression suites, and production build checks against the final codebase.
