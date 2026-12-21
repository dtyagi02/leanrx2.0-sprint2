# LearnX — Social Development Phase 8 Gap & Dependency Register

**Audit Date:** 2026-12-21  
**Baseline:** `main` @ `7cecbe4` (Migrations `0001`–`0009` applied)

---

## 1. Phase 7 Dependency Register (Required Before Formal Phase 8 Acceptance)

All items below are **Not Implemented** on `main` (designed in Phase 7.0 commit `7cecbe4` only). Any Phase 8 acceptance scenario testing moderation, reporting, audit immutability, or subject purge **cannot execute** until Phase 7 completes:

| Dep ID | Phase 7 Deliverable | Blocked Phase 8 Acceptance Capability | Design Reference |
|---|---|---|---|
| **P7-D1** | Student reporting (`POST /api/social/reports` + `ReportDialog.jsx`) | Reporting posts, comments, and replies (including on archived subjects); duplicate `409` & self-report `400` UX | `SOCIAL_MODERATION_API_CONTRACTS.md` §1 |
| **P7-D2** | Moderator capability (`users.can_moderate_social` + `requireModerationCapability()`) | Verifying LMS-only `ADMIN`s cannot moderate (`403`) while authorized moderators review cross-subject reports | `SOCIAL_MODERATION_AUTHORIZATION_MATRIX.md` §1–2 |
| **P7-D3** | Moderation status lifecycle (`ACTIVE` / `HIDDEN` / `REMOVED` + DB terminal trigger) | Hiding, restoring (mandatory reason), permanently removing content, and DB trigger `23514` validation | `SOCIAL_MODERATION_DESIGN.md` §2.B |
| **P7-D4** | Admin moderation queue (`GET/PATCH /api/admin/moderation/*` + `ModerationQueuePage.jsx`) | Filtering by status/type/reason/date, viewing target & history, confirmation modals, `403` permission UI | `SOCIAL_MODERATION_DESIGN.md` §2.F |
| **P7-D5** | Append-only audit trail (`moderation_audit_logs`, zero FKs, `42501` trigger) | Immutable history inspection and snapshot survival after account/subject deletion | `SOCIAL_MODERATION_DATABASE_DESIGN.md` §1 |
| **P7-D6** | Hidden/removed visibility filters across feeds, search, `postsCount`, `commentsCount`, replies | Proving hidden/removed content never leaks via aggregate counts, `[deleted]` parent anchors, or `404`/`403` order | `SOCIAL_MODERATION_DESIGN.md` §2.E |
| **P7-D7** | Exceptional compliance purge (`POST /api/admin/subjects/:subjectId/purge` + `chk_mod_audit_purge_counts`) | Confirming audit preservation (`discussion_post_likes` counts included) when purging an entire subject | `SOCIAL_MODERATION_API_CONTRACTS.md` §2 |
| **P7-D8** | Moderation concurrency & rate limits (`expectedReportStatus`/`expectedModerationStatus`, `socialWriteLimiter`) | Preventing silent moderator overwrites (`409`) and verifying report spam rate limits (`429`) | `SOCIAL_MODERATION_DESIGN.md` §2.C |

---

## 2. Preflight Gap Classification Register

| Finding ID | Severity | Component | Evidence | Expected Behavior | Actual Behavior | Impact | Recommended Remediation | Blocks P7? | Blocks P8? |
|---|---|---|---|---|---|---|---|---|---|
| **P8-G01** | **HIGH** | Social Moderation Feature Set | Only `0001`–`0009` exist; `discussion_posts`/`discussion_comments` have no `moderation_status`; `AdminApp.jsx` has no Moderation page; no `modules/social-moderation/` | Complete moderation reporting, queue, hide/restore/remove, immutable audit logs, and purge before final Phase 8 E2E | Only Phase 7.0 design docs exist (`7cecbe4`) | Phase 8 moderation acceptance scenarios (`A8–A10`) cannot run | Implement & verify approved Phase 7 (`0010` + backend + Admin/Student UI + tests) | No *(IS P7)* | **Yes** |
| **P8-G02** | **MEDIUM** | Playwright E2E Suite (`learnx-mfe/e2e/learnx-e2e.spec.js`) | Existing E2E has 6 scenarios (LMS A–D, Phase 5 likes, Phase 6 tabs/search/profile) | Comprehensive E2E suite covering Phases 2–7 social journeys (peer interactions, Course Discussions, comments/1-level replies + deleted parent anchor, Admin archival -> read-only UI, blocked-user social rejection, unfollow invalidation, multi-page pagination, session-switch isolation, + moderation) | Phases 2–4 & cross-feature scenarios `S4–S5`, `S9–S10`, `S12–S15`, `A3–A4`, `A7`, `X2–X8` are verified only by API integration & RTL Vitest (not real-browser Playwright) | Cross-MFE browser integration regressions on those flows would miss E2E catch | Author `social-e2e.spec.js` (or expand `learnx-e2e.spec.js`) during formal Phase 8 execution | No | **Yes** |
| **P8-G03** | **LOW** | `TESTING.md` (`L38`) | Line 38 still states `23 files, 129 tests` from commit `6a1a277` | `TESTING.md` matches actual test count on `main` (`23 files, 130 tests` after `6a296f6`) | Off by 1 test in documentation summary | Minor documentation drift only | Update `TESTING.md` test counts during Phase 7/8 closure | No | No |
| **P8-G04** | **INFORMATIONAL** | `subject.repository.js` (`L146`) | `subjectRepository.list` uses `ESCAPE '\\'` instead of `ESCAPE E'\\'` | Consistent PostgreSQL `ESCAPE E'\\'` across all SQL `ILIKE` search helpers | Works cleanly on `standard_conforming_strings = on`, differs from `ESCAPE E'\\'` used in social search repos | No runtime bug on PG; minor SQL style inconsistency | Align `subject.repository.js` to `ESCAPE E'\\'` optionally during maintenance | No | No |
| **P8-G05** | **INFORMATIONAL** | `users` Admin Capability Model (`0002`, `identity.constants.js`) | `users.role` enum has only `STUDENT | ADMIN` without `can_moderate_social` | Explicit moderator permission guard rather than assuming every LMS Admin moderates social posts | Deferred to Phase 7 migration `0010` per `SOCIAL_MODERATION_AUTHORIZATION_MATRIX.md` | Must resolve `can_moderate_social` decision in Phase 7 kickoff | Implement `can_moderate_social` cleanly in Phase 7 (`0010`) | No *(Phase 7 prereq)* | **Yes** *(via P8-G01)* |
