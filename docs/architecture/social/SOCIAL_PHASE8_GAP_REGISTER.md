# LearnX — Social Development Phase 8 Gap Register

**Reconciliation Date:** 2026-12-22 (`main` @ `826b046`)

---

## 1. Critical Security Gaps
*None identified in current backend or frontend code.* (`0` critical gaps: SQL visibility filtering executes before `LIMIT + 1`, enrollment `403` runs before visibility/deleted `404`, `requireModerationCapability()` reads live PostgreSQL state on every request, zero GraphQL social/moderation exposure, and `0010` enforces single moderator + terminal removal + audit triggers.)

---

## 2. High-Priority Functional Gaps
*None open — all Phase 7.1–7.3 features are implemented and unit/integration tested.* (Former `P8-G01` moderation implementation and `P8-G05` single-moderator schema constraint are **Resolved & Verified at API/RTL/DB level**, pending E2E execution below.)

---

## 3. Real-Browser E2E Coverage Gaps (Blocking Phase 8 Completion)

| Gap ID | Severity | Area | Current Evidence | Missing E2E Proof | Target Stage |
|---|---|---|---|---|---|
| **E2E-COV-01** | **HIGH** | Phase 7 Student Reporting & Admin Moderation E2E | Backend integration (`social.phase7-2`) + RTL (`ReportDialog.test.jsx`, `ModerationQueuePage.test.jsx`) pass in isolation | Zero real-browser Playwright flows testing `Student ReportDialog -> Designated Moderator Queue -> Under Review / Hide / Restore / Remove -> Audit Logs`, duplicate `409` UX, ordinary `ADMIN` denial, and direct-hide explicit report preservation | Phase 8.3 |
| **E2E-COV-02** | **MEDIUM** | Phase 2–4 & 6 Remaining Student Browser Journeys | Verified in backend integration & RTL Vitest | No Playwright coverage yet for profile edit (`name`/`bio`), followers/following lists, unfollow invalidating Following feed, Course Discussions (`SUBJECT` posts), 1-level comments & replies, parent deletion hiding entire thread without placeholders, multi-page `Load more`, and session-switch `resetSocialData` cache isolation | Phase 8.2 |
| **E2E-COV-03** | **MEDIUM** | Archival, Privacy & Terminal Removal E2E Cross-Checks | Verified in backend integration & RTL (`SubjectsArchivalPage.test.jsx`) | No Playwright coverage yet for Admin subject `Delete` `409` -> `Archive` -> Student read-only + reportable discussions -> `Unarchive`, unenrolled `403` direct-URL protection, and real-browser verification after Phase 7.1–7.3 code changes | Phase 8.4 |

---

## 4. E2E Infrastructure Gaps (Must Resolve in Phase 8.1 Before 8.2–8.4)

| Gap ID | Severity | Component | Evidence | Impact | Required Remediation | Target Stage |
|---|---|---|---|---|---|---|
| **E2E-INF-01** | **HIGH** | `learnx-mfe/e2e/global-setup.mjs` | Only seeds demo `admin` and `student`; `0010` defaults `can_moderate_social = FALSE` | Real-browser E2E currently has **no** authenticated moderator account able to load `/admin/moderation` without mutating dev DB | Provision one isolated E2E test moderator account (`can_moderate_social = TRUE`) in `learnx_test` inside `global-setup.mjs` using `configureSocialModerator({ ..., useTestDatabase: true })` while keeping seeded `admin` as non-moderator | Phase 8.1 |
| **E2E-INF-02** | **MEDIUM** | Immutable Audit Isolation (`moderation_audit_logs` + `global-setup.mjs`) | `moderation_audit_logs` has zero FKs and rejects `UPDATE`/`DELETE`/`TRUNCATE` (`42501`); `global-setup.mjs` `TRUNCATE ... users, subjects CASCADE` leaves prior `moderation_audit_logs` rows intact | Repeated Playwright runs accumulate historical audit rows in `learnx_test`, breaking any naive count assertion | Use unique per-run identifiers/tokens + pre-test audit baseline capture in E2E helpers without disabling DB triggers | Phase 8.1 |
| **E2E-INF-03** | **LOW** | Existing Phase 6 E2E Currency (`learnx-mfe/e2e/learnx-e2e.spec.js`) | `test:e2e` last passed against Phase 6 baseline (pre-Phase 7.1–7.3) | Must be re-executed after `0010`, updated `socialSlice`/`PostCard`/`EditableCommentBody`, and updated federated `AdminApp`/`StudentApp` bundles | Run `npm run build` + updated `test:e2e` cleanly after Phase 8.1 setup | Phase 8.1 / 8.4 |

---

## 5. Documentation Gaps & Resolved Findings
- **Resolved in Phase 8.0:** Removed obsolete `Blocked on Phase 7`, comment placeholder criteria, subject purge criteria, and stale test counts (`23/129`, `24/138`) across all 5 Phase 8 & Roadmap documents.
- **Note on Older Phase 7.0 Design Docs:** `SOCIAL_MODERATION_DATABASE_DESIGN.md` and `SOCIAL_MODERATION_TEST_STRATEGY.md` retain original Phase 7.0 design proposals; Phase 8 acceptance criteria strictly follow the reconciled decisions documented in `SOCIAL_PHASE8_PREFLIGHT_REPORT.md` §2 and the updated `SOCIAL_MODERATION_API_CONTRACTS.md` / `SOCIAL_MODERATION_AUTHORIZATION_MATRIX.md` / `SOCIAL_MODERATION_DESIGN.md`.

---

## 6. Non-Blocking Operational Notes (Informational)
- **OBS-01 (Production DB Privilege Boundary):** Local dev/test connects as PostgreSQL superuser `postgres`. Production deployment requires a dedicated non-superuser DB role granted strictly `SELECT, INSERT` on `moderation_audit_logs` (verified at least-privilege role level inside `social.phase7-1-moderation-db.test.js`).
- **OBS-02 (`subject.repository.js:146`):** Uses `ESCAPE '\\'` rather than `ESCAPE E'\\'` (functions identically under `standard_conforming_strings = on`; cosmetic consistency only).
