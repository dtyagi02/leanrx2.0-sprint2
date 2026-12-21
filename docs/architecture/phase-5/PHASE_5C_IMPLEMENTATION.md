# Phase 5C — Permanent MongoDB & Mongoose Retirement Implementation

**Status:** Complete & Verified  
**Authoritative Database:** PostgreSQL (`pg` + `node-pg-migrate`, migrations `0001`–`0005`)

---

## 1. Pre-Retirement Audit & Backup Gate

1. Completed read-only repository audit in [PHASE_5C_PRE_RETIREMENT_AUDIT.md](./PHASE_5C_PRE_RETIREMENT_AUDIT.md).
2. Executed pre-retirement backfill & parity gate against PostgreSQL `learnx` using the existing migration scripts before archival:
   - `db:migrate:users`: `sourceCount: 4`, `destinationCountAfter: 4`, `verified: true` (second run `insertedCount: 0`, `skippedExistingCount: 4`).
   - `db:migrate:curriculum`: `subjects: 2`, `topics: 10` (+ `topicPrerequisites: 7`), `questions: 10`, `resources: 9`, `enrollments: 2`, `rejectedCount: 0`, `verified: true` (second run `inserted` all `0`).
   - `db:migrate:progress-quizzes`: `lessonProgress: 9`, `quizAttempts: 3`, `rejectedCount: 0`, `verified: true` (second run `inserted` all `0`).
   - Post-test PostgreSQL `learnx` verification confirmed all 12 tables untouched (`users: 4`, `subjects: 2`, `topics: 10`, `topic_prerequisites: 7`, `questions: 10`, `resources: 9`, `enrollments: 2`, `lesson_progress: 9`, `lesson_resource_completions: 5`, `quiz_attempts: 3`, `quiz_attempt_topic_scores: 10`, `quiz_attempt_question_results: 11`).
3. **MongoDB Archival Backup:**
   - Checked host backup binaries: `mongodump.exe` / `mongorestore.exe` were not installed in `C:\Program Files\MongoDB\Server\9.0\bin` (only `mongod.exe` and `mongos.exe` exist).
   - Captured an archival backup from live MongoDB `learnx` (`127.0.0.1:27017`) at `2026-12-15T07:19:54.088Z` to `backups/mongodb-learnx-2026-12-15T07-20-00Z/` containing `.bson` binary dumps, strict `.ejson` exports, `.metadata.json` index definitions, `manifest.json`, and `SHA256SUMS.txt` (`24` hashed files covering all `8` collections / `49` documents).
   - Verified backup integrity by checking all `24` SHA-256 checksums and restoring every collection from `.ejson` into an isolated temporary MongoDB database (`learnx_backup_verify_*`, confirming restored counts `users: 4`, `subjects: 2`, `topics: 10`, `questions: 10`, `resources: 9`, `enrollments: 2`, `lessonprogresses: 9`, `quizattempts: 3`), then dropping only the temporary check database. The original `learnx` MongoDB database and `backups/mongodb-learnx-2026-12-15T07-20-00Z/` remain preserved on disk.
   - **External Environments:** Staging and production MongoDB/PostgreSQL instances are not accessible from this workstation; external environment backup and parity verification remain unverified locally and must be confirmed before retiring any staging/production MongoDB instance.

---

## 2. Files Removed, Archived & Updated

### Deleted Obsolete Models & Infrastructure
- Deleted `learnx-api/src/config/database.js`
- Deleted 8 obsolete Mongoose models:
  - `learnx-api/src/modules/auth/user.model.js`
  - `learnx-api/src/modules/subjects/subject.model.js`
  - `learnx-api/src/modules/topics/topic.model.js`
  - `learnx-api/src/modules/questions/question.model.js`
  - `learnx-api/src/modules/resources/resource.model.js`
  - `learnx-api/src/modules/enrollments/enrollment.model.js`
  - `learnx-api/src/modules/progress/lessonProgress.model.js`
  - `learnx-api/src/modules/quizzes/quizAttempt.model.js`

### Archived Historical Migration Tooling (`docs/architecture/phase-5/archive/mongodb-migration-tooling/`)
Moved outside active `learnx-api/src/` and `learnx-api/tests/` while keeping executable historical logic documented and readable (see archive [README.md](./archive/mongodb-migration-tooling/README.md)):
- `scripts/migrateUsers.js`
- `scripts/migrateCurriculumAndEnrollments.js`
- `scripts/migrateProgressAndQuizzes.js`
- `utils/mongooseOptions.js`
- `tests/replicaSetHelper.js`
- `tests/phase2.identity-migration.test.js`
- `tests/phase3.curriculum-enrollment-migration.test.js`
- `tests/phase4.progress-quiz-migration.test.js`

PostgreSQL SQL migrations `0001`–`0005` under `learnx-api/src/database/migrations/` remain untouched.

### Modified Active Code, Tests, Packages & Docs
- `learnx-api/package.json` & `learnx-api/package-lock.json`: Uninstalled `mongoose` (`removed 20 packages`), removed `db:migrate:users` / `db:migrate:curriculum` / `db:migrate:progress-quizzes` scripts, and updated `description` to PostgreSQL.
- `learnx-api/src/config/env.js`, `learnx-api/.env.example`, and local `learnx-api/.env`: Removed `MONGO_URI` and unused `boolFromEnv` helper (`REQUIRE_TRANSACTIONS` removed in 5B).
- `learnx-api/tests/phase3.curriculum-enrollment-repositories.test.js` & `phase4.progress-quiz-repositories.test.js`: Switched `ENROLLMENT_STATUSES` import from deleted `enrollment.model.js` to `enrollment.constants.js`.
- `learnx-api/tests/phase5a.runtime-decoupling.test.js`: Removed deleted `*.model.js` comparison imports while keeping full validation of frozen domain constants and 24-hex compatibility helpers.
- `learnx-api/tests/phase5b.mongodb-independence.test.js`: Removed `import mongoose` (package now uninstalled), asserted `MONGO_URI`/`REQUIRE_TRANSACTIONS` absent from `loadEnv()`, and added automated check verifying zero `mongoose`/`mongodb` packages and zero `.model.js` or `database.js` files remain.
- `learnx-mfe/e2e/global-setup.mjs`: Replaced `replicaSetHelper.js` and `connectDatabase`/`disconnectDatabase` with PostgreSQL `learnx_test` migrations, table reset, `seedDemoAccounts`/`seedCurriculum`, `/api/health/ready` check, and `closePgPool()` teardown.
- Updated documentation: `README.md`, `ARCHITECTURE.md`, `API_DOCUMENTATION.md`, `TESTING.md`, `MIGRATION.md`, `learnx-api/README.md`, `learnx-mfe/README.md`, `learnx-mfe/packages/shared/src/services/apiClient.js`, and `learnx-mfe/packages/shared/src/data/models.js`.

---

## 3. Dependency Cleanup & Verification Results

- **`npm --prefix learnx-api ls mongoose mongodb`:** `(empty)`
- **Lockfile / Manifest Scan (`package.json`, `package-lock.json`):** `0` matches for `"mongoose"`, `"mongodb"`, or `"bson"`.
- **Active Source & Test Scan (`learnx-api/src/`, `learnx-api/tests/`):** `0` imports of `mongoose`, `database.js`, `replicaSetHelper`, or `*.model.js`.
- **PostgreSQL Migrations (`learnx` and `learnx_test`):** `0001`–`0005` applied, `Pending (0): []`.
- **Live Server Verification (PostgreSQL-only):**
  - `PGPORT=1 node learnx-api/src/server.js` failed fast with exit code `1` (`PostgreSQL connection check failed during startup`).
  - Live `server.js` against `learnx_test` logged `[learnx-api] Listening on http://localhost:8097 (test) | PostgreSQL=connected`, returning `GET /api/health` (`200 { status: 'ok', service: 'LearnX API', database: 'connected' }`) and `GET /api/health/ready` (`200 { status: 'ready', service: 'LearnX API', databases: { postgres: 'connected' } }`).
- **Automated Test & Build Suites:**
  - `npm --prefix learnx-api test`: **18/18** test files passed (**96/96** tests passed, 0 failed, 0 skipped).
  - `npm --prefix learnx-mfe run test:run`: **17/17** test files passed (**107/107** tests passed, 0 failed, 0 skipped).
  - Production Vite builds (`build:admin`, `build:student`, `build:host`): All **3/3** exited with code `0`.

---

## 4. Compatibility & Remaining Limitations

- External REST, GraphQL, and `learnx-mfe` IDs remain preserved as 24-character hexadecimal strings (`legacy_mongo_id` backed by `allocateTransitionalMongoId()` via Node `crypto.randomBytes(12)`) rather than exposing PostgreSQL internal UUIDs directly; any future cutover to external UUIDs belongs to an optional future phase.
- Legacy Java/Spring Boot folder `assig2/` remains untouched as out-of-scope historical code.
- Playwright browser E2E (`npm --prefix learnx-mfe run test:e2e`) was updated in `e2e/global-setup.mjs` to bootstrap against PostgreSQL `learnx_test` instead of an ephemeral MongoDB replica set, though Playwright itself was not separately executed in this terminal session (`dist/` builds and unit/integration suites were executed directly).
