# Phase 5 — Remaining MongoDB & Mongoose Dependency Inventory

Every reference across `learnx-api/` and `learnx-mfe/` is classified below into the five lifecycle categories.

---

## 1. Infrastructure / Connection / Health Dependencies

| File | Symbol / Usage | Impact Today |
|---|---|---|
| `learnx-api/src/server.js` | `connectDatabase(env.MONGO_URI)`, `disconnectDatabase()`, `isReplicaSetSupported()` | Startup aborts if MongoDB is unreachable; graceful shutdown disconnects MongoDB |
| `learnx-api/src/config/database.js` | `mongoose.connect`, `detectTransactionSupport`, `connectDatabase`, `disconnectDatabase`, `isReplicaSetSupported` | Manages Mongoose connection & replica-set topology detection |
| `learnx-api/src/config/env.js` | `MONGO_URI`, `REQUIRE_TRANSACTIONS` | Enforced/validated environment schema |
| `learnx-api/src/modules/health/health.routes.js` | `mongoose.connection.readyState === 1` on `GET /api/health` (`database`) and `GET /api/health/ready` (`databases.mongodb`) | `/api/health` reports Mongo state; `/api/health/ready` returns `503` if Mongo is disconnected |
| `learnx-api/package.json` | `"mongoose": "^8.10.0"` dependency & description text | Package dependency |
| `learnx-api/.env.example` / `.env` | `MONGO_URI`, `REQUIRE_TRANSACTIONS` | Env config documentation & local runtime settings |

---

## 2. Active Runtime Dependencies (Non-Query Side Effects & ObjectId Utilities)

Zero active Express routes or GraphQL resolvers execute MongoDB queries (`.find()`, `.findOne()`, `.aggregate()`, `.save()`, etc.). Active runtime usage falls into three narrow patterns:

### 2.1 Enum Constants Imported from Mongoose Model Files (Model Registration Side Effect)
Importing constants from `*.model.js` currently pulls `mongoose` into runtime startup and registers Mongoose schemas:
- `learnx-api/src/modules/analytics/analytics.service.js:6` → `ENROLLMENT_STATUSES` from `enrollment.model.js`
- `learnx-api/src/modules/enrollments/enrollment.repository.js:7` → `ENROLLMENT_STATUSES` from `enrollment.model.js`
- `learnx-api/src/modules/progress/progress.service.js:6` → `ENROLLMENT_STATUSES` from `enrollment.model.js`
- `learnx-api/src/modules/topics/topic.service.js:4` → `ENROLLMENT_STATUSES` from `enrollment.model.js`
- `learnx-api/src/modules/questions/question.schema.js:3` → `QUESTION_DIFFICULTIES` from `question.model.js`
- `learnx-api/src/modules/resources/resource.schema.js:3` → `RESOURCE_TYPES` from `resource.model.js`
- `learnx-api/src/modules/subjects/subject.schema.js:3` → `SUBJECT_DIFFICULTIES` from `subject.model.js`
- `learnx-api/src/modules/topics/topic.schema.js:3` → `SUBJECT_DIFFICULTIES` from `subject.model.js`

*(Note: `quizAttempt.constants.js` and `identity.constants.js` were already cleanly split from Mongoose in Phases 2 and 4.)*

### 2.2 `mongoose.Types.ObjectId` Helper Usage for 24-Hex External Compatibility IDs
- `learnx-api/src/modules/identity/identity.service.js:3,53-55` → `allocateTransitionalMongoId()` (`new mongoose.Types.ObjectId().toHexString()`)
- `learnx-api/src/utils/pgRepositoryUtils.js:1,9-11` → `allocateTransitionalMongoId()` (`new mongoose.Types.ObjectId().toHexString()`)
- `learnx-api/src/utils/objectId.js:1,7-18` → `isValidObjectId`, `assertObjectId` (via `mongoose.Types.ObjectId`)
- Consumed by `objectIdSchema` (`validationSchemas.js:2-7`), `validateObjectIdParam` (`validateMiddleware.js:2,50-59`), `query`, `param`, and repository `findByLegacyMongoId` validators across `identity`, `subjects`, `topics`, `questions`, `resources`, `enrollments`, `progress`, and `quizzes`.

### 2.3 Security Middleware
- `learnx-api/src/middleware/sanitizeMiddleware.js` (`stripUnsafeKeys` / `sanitizeRequest`): strips keys starting with `$` or containing `.` from `req.body`, `req.query`, and `req.params`. Safe as general input hardening even post-MongoDB.

---

## 3. Migration / Backfill Utilities Only

- `learnx-api/src/database/scripts/migrateUsers.js` (reads MongoDB `users` collection -> PostgreSQL `users`)
- `learnx-api/src/database/scripts/migrateCurriculumAndEnrollments.js` (reads MongoDB `subjects`, `topics`, `questions`, `resources`, `enrollments` -> PostgreSQL)
- `learnx-api/src/database/scripts/migrateProgressAndQuizzes.js` (reads MongoDB `lessonprogresses`, `quizattempts` -> PostgreSQL)
- Supporting schema helpers imported by all 7 non-User models (`src/utils/mongooseOptions.js`) and the 8 Mongoose models (`*.model.js`).

---

## 4. Dead / Unmounted Code

| File | Usage Status | Contains |
|---|---|---|
| `learnx-api/src/modules/auth/auth.routes.js` | Never mounted in `app.js` (superseded by `createIdentityRouter`) | Imports `auth.controller.js` |
| `learnx-api/src/modules/auth/auth.controller.js` | Dead (`User.findByIdAndUpdate` in `logout`) | Direct Mongoose `User` write |
| `learnx-api/src/modules/auth/auth.service.js` | Dead (`User.exists`, `User.create`, `User.findOne`) | Direct Mongoose `User` queries |
| `learnx-api/src/utils/transaction.js` | Dead at runtime (imported only by `tests/phase1.seeder-utils.test.js`) | `withTransaction` MongoDB session wrapper |
| Root legacy Spring Boot `assig2/` | Legacy pre-Node reference project (out of Node runtime/test scope) | `H2` / Maven artifacts (`learnx.mv.db`), unrelated to MongoDB |

---

## 5. Test-Only Dependencies

- **Pure PostgreSQL Suites (4 files + 3 helpers, 0 Mongo refs):** `phase1.postgres-integration.test.js`, `phase2.identity-repository.test.js`, `phase3.curriculum-enrollment-repositories.test.js`, `phase4.progress-quiz-repositories.test.js`, plus `authTestHelper.js`, `pgIdentityTestHelper.js`, `pgCurriculumTestHelper.js`.
- **Migration Suites (3 files genuinely testing Mongo -> PG backfill):** `phase2.identity-migration.test.js`, `phase3.curriculum-enrollment-migration.test.js`, `phase4.progress-quiz-migration.test.js`.
- **Harness-Coupled Suites (12 files + `replicaSetHelper.js`):** `phase1.auth-health.test.js`, `phase1.postgres-unit.test.js`, `phase1.seeder-utils.test.js`, `phase2.cascade-transactions.test.js`, `phase2.curriculum-crud.test.js`, `phase3.enrollment-auth.test.js`, `phase3.progress-transactions.test.js`, `phase4.analytics-admin.test.js`, `phase4.hardening-verification.test.js`, `phase4.quiz-grading-progress.test.js`, `phase6.security.test.js`, `phase7.graphql-workspace.test.js`. Note: 7 of these launch a temporary local `mongod` replica set via `tests/helpers/replicaSetHelper.js` solely because historical Phase 2–4 suites still execute `connectDatabase(replicaSet.uri)` in `beforeAll` despite runtime logic using PostgreSQL `withPgTransaction`.
