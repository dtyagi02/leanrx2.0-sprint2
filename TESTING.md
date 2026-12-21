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
  - Uses `node-pg-migrate` migrations `0001`–`0006` on `learnx_test` and runs tests sequentially (`fileParallelism: false`) cleanly on PostgreSQL without any MongoDB server or driver.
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
# 1. Backend tests (19 files, 105 tests — PostgreSQL integration, security, GraphQL workspace & Social Phase 2 profiles/follows)
cd learnx-api
npm test

# 2. Frontend unit & component tests (19 files, 116 tests — includes graphqlService, Redux workspace & Social Phase 2 profile/follow tests)
cd ..\learnx-mfe
npm run test:run

# 3. Production builds + Real-browser Playwright E2E (4 suites)
npm run build
npm run test:e2e
```

---

## 5. Known Constraints & Limitations

- Local PostgreSQL (`16+` on `localhost:5432`) with both `learnx` and `learnx_test` databases must be running with `PGPASSWORD` configured in `learnx-api/.env` (or environment).
- Google Chrome must be installed (`channel: 'chrome'`) if Playwright browser binaries were skipped via `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`.
- Student unenrollment (`DELETE /api/enrollments/:id`) is not exposed by the API; enrollments persist as immutable academic records once created.
