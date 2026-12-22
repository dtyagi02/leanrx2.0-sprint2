# LearnX Testing Guide

## 1. Test Suites Overview

| Layer | Framework | Command | Location |
| :--- | :--- | :--- | :--- |
| Backend Integration, Transactions & Security | Vitest + Supertest + PostgreSQL (`pg`) | `cd learnx-api && npm test` | `learnx-api/tests/*.test.js` |
| Frontend Unit & Component Tests | Vitest + React Testing Library (`jsdom`) | `cd learnx-mfe && npm run test:run` | `learnx-mfe/apps/**/src/**/*.test.{js,jsx}` & `packages/**/src/**/*.test.{js,jsx}` |
| Real-Browser E2E & Module Federation Runtime | Playwright (system Chrome `channel: 'chrome'`) | `cd learnx-mfe && npm run test:e2e` | `learnx-mfe/e2e/learnx-e2e.spec.js` |

---

## 2. PostgreSQL Test Database Requirements

- **Unit/Integration (`learnx-api/tests/`)**:
  - Automatically targets `PG_TEST_DATABASE` (`learnx_test` by default when `NODE_ENV=test`) via `buildTestPostgresPoolConfig()` and `assertTestDatabaseName()` safeguards so tests never touch the development database (`learnx`).
  - Uses `node-pg-migrate` migrations `0001`–`0010` on `learnx_test` and runs tests sequentially (`fileParallelism: false`) cleanly on PostgreSQL without any MongoDB server or driver.
- **Playwright E2E (`learnx-mfe/e2e/global-setup.mjs` + `learnx-mfe/e2e/helpers/e2eInfra.mjs`)**:
  - **Database Safety:** `resolveValidatedE2eEnvironment()` / `resolveE2eTestDatabaseName()` (`e2eInfra.mjs`) distinguishes an absent `PG_TEST_DATABASE` (defaults to `learnx_test`) from explicitly empty (`''`), whitespace-only (`'   '`), production (`NODE_ENV=production` or `*prod*`), or dev (`'learnx'` / `PGDATABASE`) values, rejecting invalid targets before migrations or cleanup, and verifies `pending.length === 0` (`0001`–`0010`) plus `SELECT current_database()` before running `TRUNCATE ... RESTART IDENTITY CASCADE` on mutable tables.
  - **Designated Moderator Fixture:** Keeps demo `admin` (`Admin@123`) with `can_moderate_social = FALSE` and provisions an isolated `e2e_moderator` (`Moderator@123`, configurable via `E2E_MODERATOR_USERNAME`/`E2E_MODERATOR_PASSWORD`) using `configureSocialModerator({ transfer: true, useTestDatabase: true })`, asserting the single-moderator DB invariant on every setup.
  - **Audit-Log Isolation & Pagination:** Because `moderation_audit_logs` has zero foreign keys and rejects `UPDATE`/`DELETE`/`TRUNCATE` (`42501`), mutable-table resets leave prior audit rows intact. `filterRunAuditLogs()` requires a non-empty `runToken` (throwing when missing/empty/whitespace) and uses exact token-boundary matching excluding baseline IDs; `fetchRunAuditLogsViaApi()` traverses `/api/admin/moderation/audit-logs` cursor pagination (`limit` + `nextCursor`) until matches are found or pagination is exhausted. Playwright runs serially (`workers: 1`, `fullyParallel: false`).
  - **Startup & MFE Readiness:** Verifies `dist/` bundles exist on disk before spawning `vite preview` servers (`5001` Admin, `5002` Student, `5000` Host) alongside `:8080`, validates `/api/health/ready` JSON (`status: 'ready'`, `postgres: 'connected'`) and `AdminApp` / `StudentApp` `remoteEntry.js` payloads, and tears down started child processes cleanly on startup errors.
  - Prerequisites before `npm run test:e2e`: ensure PostgreSQL is running locally (`localhost:5432`, `learnx_test` exists), run `npm run build` in `learnx-mfe` so `dist/` reflects the latest source changes, and ensure ports `5000`, `5001`, `5002`, and `8080` are free.

---

## 3. Seeded Test Accounts (Dev / E2E Only)

Demo accounts and isolated E2E moderator fixture are created in `learnx_test` only (`SEED_DEMO_ACCOUNTS=true`) and existing passwords are never overwritten:
- **Ordinary Admin (non-moderator)**: `admin` / `Admin@123` (`canModerateSocial = false`)
- **Designated E2E Social Moderator**: `e2e_moderator` / `Moderator@123` (`canModerateSocial = true`, overridable via `E2E_MODERATOR_USERNAME` / `E2E_MODERATOR_PASSWORD`)
- **Student**: `student` / `Student@123`

Playwright E2E tests register unique timestamped student accounts (`e2e_alice_<ts>`, `e2e_bob_<ts>`) per run.

---

## 4. Executing Tests

```powershell
# 1. Backend tests (26 files, 146 tests — PostgreSQL integration, security, GraphQL workspace & Social Phase 2–7.4.1)
cd learnx-api
npm test

# 2. Frontend unit & component tests (27 files, 152 tests — includes graphqlService, Redux workspace/social & Phase 2–7.3 RTL suites)
cd ..\learnx-mfe
npm run test:run

# 3. Production builds + Real-browser Playwright E2E (23 scenarios: 6 LMS/Social Phase 5–6 + 2 Phase 8.1 infra + 5 Phase 8.2 Student Social Workflows + 5 Phase 8.3 Reporting & Moderation + 5 Phase 8.4 Archival, Live Revocation, Comment Pagination, Wildcard Search & GraphQL Isolation)
npm run build
npm run test:e2e
```

---

## 5. Deterministic Archive Concurrency Test Strategy (`learnx-api`)

`learnx-api/tests/social.phase3-posts-and-subject-archival.test.js` verifies PostgreSQL row-level serialization (`FOR UPDATE` vs `FOR SHARE`) without arbitrary sleep delays or mocks replacing database transactions:

- **Session Identification & Lock Contention Proof:** `runArchiveVsWriterBarrier()` records the exact PostgreSQL backend PIDs (`SELECT pg_backend_pid()`) of both the Admin archival client and the concurrent Student writer client (`executor`). While the Admin transaction holds `FOR UPDATE` after updating `is_archived = TRUE`, an independent observer pool connection polls `pg_stat_activity` (every `10ms`, bounded by a `3000ms` timeout) until the writer session shows `state = 'active'`, `wait_event_type = 'Lock'`, and `pg_blocking_pids(writer_pid)` contains `archive_pid`.
- **Safe Release & Failure Cleanup:** Only after observing actual PostgreSQL lock contention is `releaseArchiveCommit` resolved. A `try/finally` block unconditionally resolves the archive barrier, awaits `Promise.allSettled([archivePromise, writerPromise])`, and restores spies (`vi.restoreAllMocks()`) so failed assertions never leave open transactions or lingering locks.
- **Covered Scenarios (Archive Wins -> `200` / Writer `409` + DB State Assertions):**
  1. Concurrent archive and `SUBJECT` discussion creation (`POST /api/social/posts` blocked on `findByLegacyMongoIdForShare` -> `0` posts inserted).
  2. Concurrent archive and `SUBJECT` discussion editing (`PATCH /api/social/posts/:postId` blocked on `findByIdForShare` -> `title`/`body` unchanged).
  3. Concurrent archive and `SUBJECT` discussion deletion (`DELETE /api/social/posts/:postId` blocked on `findByIdForShare` -> `deleted_at`/`deleted_by` remain `NULL`).
  4. Concurrent archive and student enrollment (`POST /api/enrollments` blocked on `findByIdForShare` -> `0` enrollment rows created).
  5. Unbarriered simultaneous `Promise.all` burst combining archive, post create/edit/delete, and enrollment (zero deadlocks/`5xx`, strict post-archive DB invariants).

---

## 6. Known Constraints & Limitations

- Local PostgreSQL (`16+` on `localhost:5432`) with both `learnx` and `learnx_test` databases must be running with `PGPASSWORD` configured in `learnx-api/.env` (or environment).
- Google Chrome must be installed (`channel: 'chrome'`) if Playwright browser binaries were skipped via `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`.
- Student unenrollment (`DELETE /api/enrollments/:id`) is not exposed by the API; enrollments persist as immutable academic records once created.
