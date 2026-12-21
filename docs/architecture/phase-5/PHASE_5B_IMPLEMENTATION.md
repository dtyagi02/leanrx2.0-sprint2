# Phase 5B — MongoDB Runtime Infrastructure Decoupling Implementation

**Status:** Complete & Verified (Phase 5C has **not** started)

---

## 1. Summary of Infrastructure Changes

### 1.1 Server Startup & Shutdown Lifecycle (`learnx-api/src/server.js`)
- Removed `connectDatabase`, `disconnectDatabase`, and `isReplicaSetSupported()` from active runtime startup and shutdown.
- Initializes the PostgreSQL pool (`getPgPool()`) and validates connectivity via `checkPostgresReadiness()` during startup, throwing `PostgreSQL connection check failed during startup` (exit code `1`) if PostgreSQL is unreachable so the API fails fast rather than running broken or reporting ready.
- Logs `[learnx-api] Listening on http://localhost:<PORT> (<NODE_ENV>) | PostgreSQL=<status>`.
- Preserves graceful HTTP server closing and PostgreSQL pool draining (`await closePgPool()`) in `SIGINT` and `SIGTERM` shutdown handlers.

### 1.2 PostgreSQL-Only Health & Readiness Endpoints (`learnx-api/src/modules/health/health.routes.js`)
- Removed `mongoose` from `health.routes.js`.
- **Old vs. New Response Contracts:**
  - `GET /api/health` (Liveness + DB status — exact JSON key compatibility preserved for frontend `useApiStatus.js` and existing health consumers):
    - Old: `200 { "status": "ok", "service": "LearnX API", "database": "<mongo connected|disconnected>" }`
    - New: `200 { "status": "ok", "service": "LearnX API", "database": "<pg connected|disconnected>" }`
  - `GET /api/health/ready` (Readiness probe):
    - Old: `200 | 503 { "status": "ready|not_ready", "service": "LearnX API", "databases": { "mongodb": "...", "postgres": "..." } }`
    - New: `200 | 503 { "status": "ready|not_ready", "service": "LearnX API", "databases": { "postgres": "connected|unavailable" } }` (removes obsolete `mongodb` field; MongoDB no longer affects readiness).

### 1.3 Environment Configuration (`learnx-api/src/config/env.js` & `.env.example`)
- Removed obsolete `REQUIRE_TRANSACTIONS` from `envSchema` and `.env.example`.
- Retained `MONGO_URI` (optional with default) in `env.js` and documented it in `.env.example` solely for historical MongoDB backfill scripts (`db:migrate:users`, `db:migrate:curriculum`, `db:migrate:progress-quizzes`).

### 1.4 Test Harness Decoupling
- Removed MongoDB (`mongoose`, `connectDatabase`, `disconnectDatabase`, `dropDatabase`, and `replicaSetHelper.js`) from all 12 PostgreSQL-only test suites:
  - `phase1.auth-health.test.js`, `phase1.postgres-unit.test.js`, `phase1.seeder-utils.test.js`, `phase2.cascade-transactions.test.js`, `phase2.curriculum-crud.test.js`, `phase3.enrollment-auth.test.js`, `phase3.progress-transactions.test.js`, `phase4.analytics-admin.test.js`, `phase4.hardening-verification.test.js`, `phase4.quiz-grading-progress.test.js`, `phase6.security.test.js`, `phase7.graphql-workspace.test.js`.
- Retained MongoDB setup intact on the 3 genuine MongoDB-to-PostgreSQL historical migration suites (`phase2.identity-migration.test.js`, `phase3.curriculum-enrollment-migration.test.js`, `phase4.progress-quiz-migration.test.js`).
- Added `learnx-api/tests/phase5b.mongodb-independence.test.js` proving full end-to-end API & GraphQL operation with `mongoose.connection.readyState === 0` and unreachable `MONGO_URI`.

---

## 2. MongoDB-Unavailable Live Verification Evidence

Verified both in live `server.js` subprocess runs and automated Vitest suites:
1. **PostgreSQL Failure Fast-Fail Check:** Spawning `node src/server.js` with `PGPORT=1` and `MONGO_URI=mongodb://127.0.0.1:1/unreachable` exited immediately with code `1` and logged `PostgreSQL connection check failed during startup`.
2. **Live `server.js` with Unreachable MongoDB:** Spawning `node src/server.js` on `PORT=8095` against isolated `learnx_test` with `MONGO_URI=mongodb://127.0.0.1:1/unreachable_mongo` logged `PostgreSQL=connected` (no MongoDB reference) and returned expected live responses:
   - `GET /api/health` → `200 { status: 'ok', service: 'LearnX API', database: 'connected' }`
   - `GET /api/health/ready` → `200 { status: 'ready', service: 'LearnX API', databases: { postgres: 'connected' } }`
   - `POST /api/auth/login` (admin + student) → `200`
   - `POST /api/subjects`, `/api/topics`, `/api/resources`, `/api/questions`, `/api/enrollments` → `201`
   - `POST /api/progress/resources/:id/complete` → `200`
   - `POST /api/quiz-attempts` → `201`
   - `POST /api/graphql` (`studentWorkspace`) → `200` (`enrollmentStatus: 'COMPLETED'`, `topicCompleted: true`, `attemptQuestionSnapshot: 'Live Q?'`, `totalAttempts: 1`)
   - `GET /api/admin/students/metrics` → `200 { activeStudents: 1, averageAccuracy: 100 }`

---

## 3. Regression Test & Build Results

- **Backend (`npm --prefix learnx-api test`):** **21/21** test files passed (**102/102** tests passed, 0 failed, 0 skipped, exit code `0`; duration reduced to `87.53s`).
- **Frontend (`npm --prefix learnx-mfe run test:run`):** **17/17** test files passed (**107/107** tests passed, 0 failed, 0 skipped, exit code `0`).
- **Frontend Production Builds (`build:admin`, `build:student`, `build:host`):** All 3 Vite builds succeeded (exit code `0`).

---

## 4. Intentionally Retained Until Phase 5C & Known Limitations

- **Retained Files:** `package.json` `"mongoose"` dependency, `src/config/database.js`, `src/**/*.model.js`, `src/utils/mongooseOptions.js`, `src/database/scripts/migrate*.js`, `tests/helpers/replicaSetHelper.js`, and the 3 migration tests (`phase2.identity-migration`, `phase3.curriculum-enrollment-migration`, `phase4.progress-quiz-migration`).
- **Known Limitations:** External process `child.kill('SIGTERM')` on Windows terminates the process at OS level without invoking Node's JS `SIGINT`/`SIGTERM` shutdown callbacks; graceful `closePgPool()` draining itself is directly verified in `phase1.postgres-unit.test.js`, and `server.js` shutdown hooks remain verified by code inspection.
