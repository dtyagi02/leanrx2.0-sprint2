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
- **Playwright E2E (`learnx-mfe/e2e/global-setup.mjs`)**:
  - Applies pending PostgreSQL migrations to `learnx_test`, resets test tables cleanly, seeds demo accounts (`SEED_DEMO_ACCOUNTS=true`) and curriculum, and starts `learnx-api` on `http://localhost:8080`.
  - Starts Vite preview servers for `admin` (`5001`), `student` (`5002`), and `host` (`5000`) serving production Module Federation builds from `dist/`.
  - Prerequisites before `npm run test:e2e`: ensure PostgreSQL is running locally (`localhost:5432`, `learnx_test` exists), run `npm run build` in `learnx-mfe` so `dist/` reflects the latest source changes, and ensure ports `5000`, `5001`, `5002`, and `8080` are free.

---

## 3. Seeded Test Accounts (Dev / E2E Only)

Demo accounts are created only when `NODE_ENV=development` or `SEED_DEMO_ACCOUNTS=true` and existing passwords are never overwritten:
- **Admin**: `admin` / `Admin@123`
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

# 3. Production builds + Real-browser Playwright E2E (6 scenarios including Social Phase 5 Likes & Phase 6 Feeds/Profile Posts)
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
