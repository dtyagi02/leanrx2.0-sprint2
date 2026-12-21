# Phase 5 — Recommended MongoDB Retirement Sequence

Because **100% of business collections** already run exclusively on PostgreSQL, Phase 5 focuses cleanly on **de-coupling, verifying, and safely retiring MongoDB** in controlled low-risk sub-phases rather than domain-by-domain table migrations.

---

## Sub-Phase 5A — Decouple Constants, Dead Code & `mongoose` Helper Imports (Zero Infra Change)

- **Scope:**
  1. Extract shared domain enums out of Mongoose `*.model.js` files into dedicated constant modules (matching existing `identity.constants.js` and `quizAttempt.constants.js`):
     - `ENROLLMENT_STATUSES` → `enrollment.constants.js` (update `analytics.service.js`, `enrollment.repository.js`, `progress.service.js`, `topic.service.js`)
     - `SUBJECT_DIFFICULTIES` → `subject.constants.js` (update `subject.schema.js`, `topic.schema.js`)
     - `QUESTION_DIFFICULTIES` → `question.constants.js` (update `question.schema.js`)
     - `RESOURCE_TYPES` → `resource.constants.js` (update `resource.schema.js`)
  2. Replace `new mongoose.Types.ObjectId().toHexString()` in `identity.service.js` and `pgRepositoryUtils.js` with dependency-free `crypto.randomBytes(12).toString('hex')` (preserving identical 24-hex output), and replace `mongoose.Types.ObjectId.isValid` in `objectId.js` with strict `/^[0-9a-f]{24}$/` validation.
  3. Remove confirmed dead files: `auth.routes.js`, `auth.controller.js`, `auth.service.js` (keeping `identity.*`), and retire `utils/transaction.js` once test coverage moves off it.
- **Why First:** Eliminates every hidden runtime import of `mongoose` without touching startup, `/api/health`, API contracts, or database connections.

---

## Sub-Phase 5B — Health Probe Alignment, Startup Decoupling & Test Harness Cleanup

- **Scope:**
  1. Decouple `server.js` from fatal MongoDB startup (`connectDatabase` becomes optional behind an explicit feature/deprecation flag or is removed after parity check) so `learnx-api` boots cleanly when PostgreSQL is healthy and MongoDB is stopped.
  2. Update `GET /api/health` and `GET /api/health/ready` contracts safely (explicit user/contract check required before changing JSON schema):
     - Transition `/api/health` (`database`) and `/api/health/ready` (`databases.postgres`, removing/optionalizing `mongodb`) so readiness reflects PostgreSQL rather than failing 503 when MongoDB is off.
  3. Refactor the 12 harness-coupled test files (`phase1.auth-health`, `phase1.postgres-unit`, `phase1.seeder-utils`, `phase2.cascade-transactions`, `phase2.curriculum-crud`, `phase3.*`, `phase4.analytics-admin`, `phase4.hardening-verification`, `phase4.quiz-grading-progress`, `phase6.security`, `phase7.graphql-workspace`) to remove `connectDatabase()`, `dropDatabase()`, and `replicaSetHelper` (`mongod` process spawning), cutting backend test runtime drastically and eliminating local `mongod` test dependency.
- **Why Second:** Proves the entire API and automated suite pass cleanly with MongoDB disconnected before permanently deleting historical models/scripts.

---

## Sub-Phase 5C — Final Archive, Model Removal & Package Cleanup

- **Dependencies:** All Sub-Phase 5B checks green; archival `mongodump` backup verified; one-off migration window closed.
- **Scope:**
  1. Run final parity verification (`migrateUsers`, `migrateCurriculumAndEnrollments`, `migrateProgressAndQuizzes` dry/parity audit) and archive MongoDB dump safely out-of-band.
  2. Archive/remove legacy Mongoose models (`*.model.js`), `utils/mongooseOptions.js`, `config/database.js`, backfill scripts (`migrateUsers.js`, `migrateCurriculumAndEnrollments.js`, `migrateProgressAndQuizzes.js`), migration test suites (`phase2.identity-migration`, `phase3.curriculum-enrollment-migration`, `phase4.progress-quiz-migration`), `replicaSetHelper.js`, and `MONGO_URI` / `REQUIRE_TRANSACTIONS` env settings.
  3. Uninstall `mongoose` from `learnx-api/package.json` cleanly and update root docs (`README.md`, `ARCHITECTURE.md`, `API_DOCUMENTATION.md`, `TESTING.md`).

---

## Optional Future Sub-Phase 5D — External API ID Transition (`legacy_mongo_id` → UUID)

- **Strictly Optional & Deferred:** Only if LearnX later decides to remove 24-hex `legacy_mongo_id` compatibility IDs and `original_topic_id`/`original_question_id` regex limits in favor of PostgreSQL UUIDs across REST/GraphQL payloads, JWT `sub`, and `learnx-mfe` tests. Keeping Sub-Phase 5D separate guarantees MongoDB retirement (5A–5C) introduces **zero frontend or API ID contract breaking changes**.
