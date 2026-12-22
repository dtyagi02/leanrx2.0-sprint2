# LearnX — Social Development Phase 8 Execution Plan

**Status:** Phase 8 Complete (Local Full-Repo Release Acceptance Passed — Production/Staging Deployment & CI Pending)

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

## Stage 8.3 — Content Reporting & Admin Moderation Workflows E2E (`S12`, `A3`, `A5`–`A9`) (**COMPLETE**)
- **Scope:** Implemented end-to-end real-browser moderation journeys spanning Host, Student (`:5002`), Admin (`:5001`), Express API (`:8080`), and PostgreSQL `learnx_test` (`E2E-COV-01`).
- **Delivered:**
  - Extended [`learnx-mfe/e2e/helpers/socialE2eHelpers.mjs`](../../../learnx-mfe/e2e/helpers/socialE2eHelpers.mjs) with multi-context Admin/Moderator browser sign-in helpers (`signInAdminInBrowser`, `signInOrdinaryAdminInBrowser`, `signInModeratorInBrowser`) and cursor-paginated `openReportDetailInQueue`.
  - [`learnx-mfe/e2e/phase8-3-reporting.spec.js`](../../../learnx-mfe/e2e/phase8-3-reporting.spec.js) (`1` test) — `ReportDialog` for posts, top-level comments, and 1-level replies; all 7 report reasons; missing reason & length validation; self-report exclusion/denial (`400`); duplicate open `409`; independent second-student `201`; blocked/unenrolled `403`; and archived subject reporting.
  - [`learnx-mfe/e2e/phase8-3-moderator-authorization.spec.js`](../../../learnx-mfe/e2e/phase8-3-moderator-authorization.spec.js) (`1` test) — Separate contexts for `STUDENT`, ordinary `ADMIN` (`canModerateSocial: false`, hidden nav, `/admin/moderation` permission-denied UI, all moderation endpoints `403`), and designated moderator (`canModerateSocial: true`, nav/queue/audit `200`, `/api/social/*` `403`).
  - [`learnx-mfe/e2e/phase8-3-content-moderation.spec.js`](../../../learnx-mfe/e2e/phase8-3-content-moderation.spec.js) (`2` tests) — Queue filters & empty state, report lifecycle transitions (`PENDING -> UNDER_REVIEW -> DISMISSED`, `PENDING -> RESOLVED_ACTION_TAKEN`), terminal `409`, stale concurrent `409`, direct moderation leaving open reports untouched, `HIDE_CONTENT` -> `RESTORE_CONTENT` visibility propagation, separate `REMOVE_CONTENT` (`409` restore, `404` student reads), and placeholder-free parent comment thread removal (`C_parent` + replies hidden, sibling preserved).
  - [`learnx-mfe/e2e/phase8-3-audit-logs.spec.js`](../../../learnx-mfe/e2e/phase8-3-audit-logs.spec.js) (`1` test) — Read-only Audit Logs tab filters, `Load more audit logs` pagination across `>20` entries, absence of edit/delete buttons, exact `runToken` correlation via `fetchRunAuditLogsViaApi()`, non-fabrication of `reportExternalId` on direct content moderation, and survival across mutable cleanup.
- **Verified Results:** Focused Phase 8.3 run (`5/5` passed in `1.5m`) + two consecutive full `npm --prefix learnx-mfe run test:e2e` runs (`18/18` passed in `2.8m`, then `18/18` passed in `3.3m`, zero failures/skips). Phase `8.4` remains pending.

---

## Stage 8.4 — Security, Privacy, Archival & Final Acceptance Gate (`A2`, `A4`, `S14`, `G1`) (**COMPLETE**)
- **Scope:** Closed remaining cross-boundary privacy, archival, comment pagination, wildcard search, live revocation, and GraphQL isolation E2E gaps (`E2E-COV-03`), and executed the full-repository verification gate across PostgreSQL, Express backend, React/RTL frontend, all 3 MFE production builds, and two consecutive full Playwright runs.
- **Delivered:**
  - [`learnx-mfe/e2e/phase8-4-archival-and-auth-revocation.spec.js`](../../../learnx-mfe/e2e/phase8-4-archival-and-auth-revocation.spec.js) (`2` tests) — Admin `SubjectsPage` delete `409` conflict CTA -> `Archive Subject` -> Host catalog hide & `409` mutations -> `Unarchive Subject` (`A2`); designated moderator `/student/*` `RoleAccessDenied` & `/api/social/*` `403` isolation (`A4`); live mid-session revocation via `configureSocialModerator({ revoke: true })` and live Admin student block (`S14`).
  - [`learnx-mfe/e2e/phase8-4-pagination-search-graphql.spec.js`](../../../learnx-mfe/e2e/phase8-4-pagination-search-graphql.spec.js) (`3` tests) — Comment `Load more comments` pagination (`22` active top-level comments + replies + identical timestamps + deleted/hidden/removed exclusions + archived read); literal `%` and `_` SQL wildcard escaping in Student UI & API; GraphQL `studentWorkspace` security, social/moderation exclusion, unauthenticated/blocked/ADMIN/moderator denial, and REST coexistence (`G1`).
- **Final Local Gate Verified Results:**
  1. `learnx` & `learnx_test` migrations: `0001`–`0010` applied, `Pending (0)`.
  2. `npm --prefix learnx-api test`: `26` files, `146` tests passed (`0` failed, `0` skipped, `403.76s`).
  3. `npm --prefix learnx-mfe run test:run`: `27` files, `152` tests passed (`0` failed, `0` skipped, `207.47s`).
  4. `npm --prefix learnx-mfe run build`: `admin` (`58.75s`), `student` (`1m 3s`), `host` (`44.00s`) succeeded.
  5. `npm --prefix learnx-mfe run test:e2e`: `23/23` passed in Run 1 (`5.0m`), and `23/23` passed in consecutive Run 2 (`4.8m`) (`0` failed, `0` skipped).
- **Important Caveat:** All verification ran locally against `learnx_test` (`postgres` superuser); CI workflows, staging environment verification, and production least-privilege DB role provisioning remain outside local test execution.
