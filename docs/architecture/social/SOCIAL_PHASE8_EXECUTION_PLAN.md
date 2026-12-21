# LearnX — Social Development Phase 8 Execution Plan

**Status:** Phase 8.2 Complete (Ready for Phase 8.3 Moderation E2E Authorization)

Phase 8 executes in five strictly gated stages (`8.0` through `8.4`). Each stage stops at its exit gate for verification before advancing.

---

## Stage 8.0 — Repository Reconciliation & Preflight (**COMPLETE**)
- **Scope:** Read-only repository, PostgreSQL, backend, frontend, and Playwright infrastructure audit; reconcile Phase 7.1–7.3 product decisions and rewrite all five Phase 8 & Roadmap documents.
- **Deliverables:** Reconciled `SOCIAL_PHASE8_PREFLIGHT_REPORT.md`, `SOCIAL_PHASE8_ACCEPTANCE_MATRIX.md`, `SOCIAL_PHASE8_GAP_REGISTER.md`, `SOCIAL_PHASE8_EXECUTION_PLAN.md`, and `SOCIAL_PHASE_ROADMAP.md`.
- **Dependencies:** Phase 7.3 commit `826b046`.
- **Acceptance Criteria:** Zero code/migration changes; zero contradictions regarding subject retirement, comment thread deletion, explicit report resolution, or single-moderator privileges.
- **Stop Condition:** Complete Phase 8.0 docs, commit on `main`, and stop for explicit approval before Phase 8.1.

---

## Stage 8.1 — E2E Infrastructure & Test Fixtures (**COMPLETE**)
- **Scope:** Prepared deterministic Playwright infrastructure against `learnx_test` and built Module Federation bundles without touching production logic or weakening DB immutability triggers.
- **Delivered:**
  - Added [`learnx-mfe/e2e/helpers/e2eInfra.mjs`](../../../learnx-mfe/e2e/helpers/e2eInfra.mjs) and hardened [`learnx-mfe/e2e/global-setup.mjs`](../../../learnx-mfe/e2e/global-setup.mjs) via `resolveValidatedE2eEnvironment()` / `resolveE2eTestDatabaseName()` (defaulting to `learnx_test` only when absent while rejecting explicitly empty/whitespace/`learnx`/`*prod*` values before migrations or `TRUNCATE`), `SELECT current_database()` verification, `0001`–`0010` migration parity (`pending: 0`), `dist/` artifact presence, `/api/health/ready` JSON DB readiness, `remoteEntry.js` Module Federation readiness, and `try/catch` process/pool teardown on startup failures.
  - Kept seeded `admin` (`can_moderate_social = FALSE`) as ordinary non-moderator `ADMIN` and provisioned isolated E2E moderator `e2e_moderator` in `learnx_test` via `configureSocialModerator({ transfer: true, useTestDatabase: true })`, asserting the single-moderator DB invariant.
  - Added strict audit-log baseline & token-boundary correlation (`createRunToken()`, `capturePgAuditBaseline()`, `filterRunAuditLogs()` throwing on missing/empty/whitespace `runToken`, plus cursor-paginated `fetchRunAuditLogsViaApi()` traversing `/api/admin/moderation/audit-logs` via `nextCursor`), respecting append-only `moderation_audit_logs` triggers (`42501`), plus serial Playwright execution (`workers: 1`, `fullyParallel: false`).
  - Added [`learnx-mfe/e2e/phase8-1-infra.spec.js`](../../../learnx-mfe/e2e/phase8-1-infra.spec.js) (`2/2` tests) verifying empty/whitespace/unsafe `PG_TEST_DATABASE` rejection via `globalSetup()`, migration readiness, idempotent setup, strict token & cursor-paginated audit isolation across mutable cleanup, Host/Admin/Student MF runtimes, and 3-identity authorization boundaries.
- **Verified Results (Phase 8.1.1):** Focused `npm --prefix learnx-mfe run test:e2e -- e2e/phase8-1-infra.spec.js` (`2/2` passed, `24.1s`), followed by two consecutive full `npm --prefix learnx-mfe run test:e2e` runs (`8/8` passed in `49.9s`, then `8/8` passed in `51.9s`, zero failures/skips). Phases `8.2`–`8.4` remain pending.

---

## Stage 8.2 — Student Social Workflows E2E (`S1`–`S11`, `S13`) (**COMPLETE**)
- **Scope:** Implemented real-browser Playwright coverage for Phases 2–6 student social journeys across `Host`, `StudentApp`, Express APIs, Redux `socialSlice`, and `learnx_test` (`E2E-COV-02`).
- **Delivered:**
  - [`learnx-mfe/e2e/helpers/socialE2eHelpers.mjs`](../../../learnx-mfe/e2e/helpers/socialE2eHelpers.mjs) — Shared isolated student/subject/enrollment fixture builders and multi-context browser sign-in helpers.
  - [`learnx-mfe/e2e/phase8-2-profiles-follows.spec.js`](../../../learnx-mfe/e2e/phase8-2-profiles-follows.spec.js) (`1` test) — Profile edit validation & persistence, peer privacy, discovery (blocked exclusion), follow/unfollow, `/followers` & `/following`, viewer-scoped counts, and self-follow `400`.
  - [`learnx-mfe/e2e/phase8-2-discussions-comments.spec.js`](../../../learnx-mfe/e2e/phase8-2-discussions-comments.spec.js) (`2` tests) — General post CRUD & `403`, 1-level comments & replies editing/deletion, placeholder-free parent thread deletion, Subject enrollment `403` vs `ENROLLED`/`IN_PROGRESS`/`COMPLETED`, and Archived Subject read-only `409`.
  - [`learnx-mfe/e2e/phase8-2-feeds-sessions-privacy.spec.js`](../../../learnx-mfe/e2e/phase8-2-feeds-sessions-privacy.spec.js) (`2` tests) — Submit-only search, Clear, multi-page cursor pagination (`Load more`) with mid-pagination insert & `HIDDEN`/`REMOVED` exclusion, Following feed & unfollow invalidation, privacy/count assertions, and concurrent context/Redux session isolation (`S13`).
- **Verified Results:** Focused Phase 8.2 run (`5/5` passed in `1.3m`) + two consecutive full `npm --prefix learnx-mfe run test:e2e` runs (`13/13` passed in `2.0m`, then `13/13` passed in `2.0m`, zero failures/skips). Phases `8.3`–`8.4` remain pending.

---

## Stage 8.3 — Content Reporting & Admin Moderation Workflows E2E (`S12`, `A3`, `A5`–`A9`)
- **Scope:** Implement end-to-end real-browser moderation journeys spanning Host, Student (`:5002`), Admin (`:5001`), Express API (`:8080`), and PostgreSQL `learnx_test` (`E2E-COV-01`).
- **Exact Deliverables:** Playwright moderation E2E suite covering:
  - Student `ReportDialog` on peer post & peer comment/reply (absent on own content, duplicate `409` handling, reported content stays visible).
  - Non-moderator `admin` has hidden `Moderation` nav & `RoleAccessDenied` / `403` on `/admin/moderation`.
  - Designated moderator opens `/admin/moderation`, filters/paginates queue, inspects `ReportDetailModal`, performs `PENDING -> UNDER_REVIEW -> RESOLVED_ACTION_TAKEN` (`HIDE_CONTENT`) and `DISMISSED`.
  - Direct `HIDE_CONTENT` -> student invisibility (feeds, search, `postsCount`, post detail `404`) without resolving open reports -> `RESTORE_CONTENT` -> visibility restored.
  - Direct `REMOVE_CONTENT` on parent comment with inline confirmation -> entire thread hidden from student without placeholders, no Restore control shown -> `Audit Logs` read-only tab displays new baseline-isolated entries cleanly.
- **Dependencies:** Phase 8.2 complete (or Phase 8.1 moderator fixture ready).
- **Required Tests:** Full Phase 8.3 Playwright moderation suite passing with zero console/page/`5xx` errors.
- **Acceptance Criteria:** Scenarios `S12`, `A3`, `A5`–`A9` reach **Verified in Playwright**.
- **Stop Condition:** Stop and report Phase 8.3 results before final Phase 8.4 acceptance gate.

---

## Stage 8.4 — Security, Privacy, Archival & Final Acceptance Gate (`S10`, `S11`, `S14`, `A2`, `A4`, `G1`)
- **Scope:** Complete remaining cross-boundary privacy/archival E2E checks (`E2E-COV-03`), re-run all backend, frontend, build, migration, DB-parity, and Playwright E2E checks cleanly on final HEAD, and close Phase 8 docs.
- **Exact Deliverables:**
  - Playwright coverage for: Admin `Delete` `409` -> `Archive` -> Student read-only + reportable course discussions -> `Unarchive`, unenrolled `403` on discussions/reports, blocked student `403`/logout revocation on social & reporting, designated moderator `403` on `/api/social/*`, and GraphQL LMS isolation.
  - Final full-repo verification run:
    1. `learnx` & `learnx_test` migration parity (`0001`–`0010`, `Pending: 0`) + DB `moderation_audit_logs` trigger/immutability probe.
    2. `npm --prefix learnx-api test` (100% pass, `0` skipped).
    3. `npm --prefix learnx-mfe run test:run` (100% pass, `0` skipped).
    4. `npm --prefix learnx-mfe run build` (`admin`, `student`, `host` succeeded).
    5. `npm --prefix learnx-mfe run test:e2e` (all LMS + Social + Moderation Playwright scenarios green, `0` page/console/`5xx` errors).
  - Update `SOCIAL_PHASE8_ACCEPTANCE_MATRIX.md`, `SOCIAL_PHASE8_GAP_REGISTER.md`, `SOCIAL_PHASE_ROADMAP.md`, and `TESTING.md` with verified final numbers.
- **Dependencies:** Phases `8.1`, `8.2`, `8.3` complete.
- **Acceptance Criteria:** Zero `CRITICAL` or `HIGH` gaps remaining; every scenario `S1`–`S14`, `A1`–`A9`, `G1` marked **Verified in Playwright** (and DB/API verified where noted); clean `main` working tree pushed to `origin/main`.
- **Stop Condition:** Final Phase 8 Acceptance Report delivered; awaiting release/deployment approval.
