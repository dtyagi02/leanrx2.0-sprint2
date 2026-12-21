# Phase 5B — Pre-Implementation Audit (MongoDB Infrastructure Decoupling)

**Audit Date:** 2026-12-15  
**Mode:** Read-Only Pre-Implementation Verification (completed prior to modifying any code)

---

## 1. Confirmed Absence of Active Business-Domain MongoDB Queries

Re-verified across `learnx-api/src/`:
- Zero active Express controllers, services, repositories, GraphQL resolvers, middleware, or seeders import Mongoose models or execute MongoDB queries.
- All business domains (`users`, `subjects`, `topics`, `topic_prerequisites`, `questions`, `resources`, `enrollments`, `lesson_progress`, `lesson_resource_completions`, `quiz_attempts`, `quiz_attempt_topic_scores`, `quiz_attempt_question_results`) execute solely on PostgreSQL.

---

## 2. Active Startup, Shutdown, Readiness & Config Dependencies

| Component | File | Current MongoDB Dependency | Phase 5B Action |
|---|---|---|---|
| Express Bootstrap & Shutdown | `src/server.js` | Fatal `await connectDatabase(env.MONGO_URI, { requireTransactions: env.REQUIRE_TRANSACTIONS })`; logs `isReplicaSetSupported()`; calls `disconnectDatabase()` on `SIGINT`/`SIGTERM` | Remove `connectDatabase`, `disconnectDatabase`, and `isReplicaSetSupported()` from startup/shutdown; verify PostgreSQL connectivity at startup (`checkPostgresReadiness()` failing fast if unavailable) and drain `closePgPool()` cleanly on shutdown |
| Health & Readiness Routes | `src/modules/health/health.routes.js` | `GET /api/health` sets `database` from `mongoose.connection.readyState === 1`; `GET /api/health/ready` requires `mongoConnected && pgResult.ready` (`databases.mongodb`) | Probe PostgreSQL via `checkPostgresReadiness()` for both `/api/health` and `/api/health/ready`; remove `mongoose` import and obsolete `databases.mongodb` readiness field while preserving `/api/health` JSON shape (`status`, `service`, `database`) |
| Environment Config | `src/config/env.js`, `.env.example` | Defines `MONGO_URI` (defaulting to local URI) and `REQUIRE_TRANSACTIONS` (default `false`, used only by `server.js`) | Remove `REQUIRE_TRANSACTIONS` (runtime MongoDB transactions no longer exist); keep optional `MONGO_URI` solely for retained historical `migrate*.js` CLI scripts and clearly document it as migration-only in `.env.example` |
| Mongo Connection Helper | `src/config/database.js` | Exports `connectDatabase`, `disconnectDatabase`, `isReplicaSetSupported`, `detectTransactionSupport` | Retain intact because `migrateUsers.js`, `migrateCurriculumAndEnrollments.js`, `migrateProgressAndQuizzes.js`, and 3 historical migration tests still import `connectDatabase` / `disconnectDatabase` |
| Backfill Scripts & Models | `src/database/scripts/migrate*.js`, `src/**/*.model.js`, `src/utils/mongooseOptions.js` | Require MongoDB as source archive | Retain untouched for Phase 5C archival/removal |

---

## 3. Classification of All 20 Backend Test Files (`learnx-api/tests/`)

| Classification | Count | Test Files | Phase 5B Action |
|---|---|---|---|
| **1A. PostgreSQL-Only (Already Clean)** | 5 (+3 helpers) | `phase1.postgres-integration.test.js`, `phase2.identity-repository.test.js`, `phase3.curriculum-enrollment-repositories.test.js`, `phase4.progress-quiz-repositories.test.js`, `phase5a.runtime-decoupling.test.js` (`authTestHelper.js`, `pgIdentityTestHelper.js`, `pgCurriculumTestHelper.js`) | No changes required |
| **1B. PostgreSQL-Only Behavior Carrying Obsolete Mongo Harness Boilerplate** | 12 | `phase1.auth-health.test.js`, `phase1.postgres-unit.test.js`, `phase1.seeder-utils.test.js`, `phase2.cascade-transactions.test.js`, `phase2.curriculum-crud.test.js`, `phase3.enrollment-auth.test.js`, `phase3.progress-transactions.test.js`, `phase4.analytics-admin.test.js`, `phase4.hardening-verification.test.js`, `phase4.quiz-grading-progress.test.js`, `phase6.security.test.js`, `phase7.graphql-workspace.test.js` | Remove `mongoose`, `connectDatabase()`, `disconnectDatabase()`, `dropDatabase()`, and `replicaSetHelper.js` (`startTestReplicaSet`) imports/calls; preserve all PostgreSQL tests, rollback tests, concurrency checks, and `closePgPool()` isolation; update `/api/health` & `/api/health/ready` assertions to reflect PostgreSQL-only readiness |
| **2. MongoDB-to-PostgreSQL Migration Tests** | 3 | `phase2.identity-migration.test.js`, `phase3.curriculum-enrollment-migration.test.js`, `phase4.progress-quiz-migration.test.js` | **Retain MongoDB setup intact** (these genuinely test MongoDB -> PostgreSQL historical backfills) |
| **3. Mixed Integration Tests** | 0 | None | — |

*(Note: `tests/helpers/replicaSetHelper.js` is retained unused until Phase 5C cleanup per Phase 5B scope rules.)*

---

## 4. Frontend & External Monitoring Health Consumers Audited

- **`learnx-mfe/packages/shared/src/useApiStatus.js`:** Polls `GET ${API_BASE_URL}/health` every 15 seconds and reads only `response.ok` (`200`). Keeping `/api/health` returning HTTP `200` with `{ status: 'ok', service: 'LearnX API', database: pgResult.ready ? 'connected' : 'disconnected' }` preserves full frontend and test compatibility while removing Mongoose completely.
- **Readiness Endpoint Consumers (`GET /api/health/ready`):** Checked by `phase1.postgres-unit.test.js` and documented in `docs/architecture/phase-1/` & `README.md`. Updating payload to `{ status: 'ready' | 'not_ready', service: 'LearnX API', databases: { postgres: 'connected' | 'unavailable' } }` makes PostgreSQL the sole readiness authority.
