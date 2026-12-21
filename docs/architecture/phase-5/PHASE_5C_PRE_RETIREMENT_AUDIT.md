# Phase 5C — Pre-Retirement Audit (MongoDB & Mongoose)

**Audit Mode:** Strictly Read-Only (completed prior to any file deletion, archival, or `package.json` modification)  
**Target State:** PostgreSQL (`pg`) as the sole supported runtime database; complete removal of `mongoose` and MongoDB infrastructure.

---

## 1. Repository & Codebase Occurrence Classification

A full repository search across `learnx-api/`, `learnx-mfe/`, root documentation, and environment configuration classified all remaining occurrences of `mongoose`, `MongoClient`, `MONGO_URI`, `REQUIRE_TRANSACTIONS`, `connectDatabase`, `disconnectDatabase`, `mongooseOptions`, `replicaSetHelper`, and MongoDB backfill scripts:

### A. Active Runtime Business Dependencies
**Confirmed: ZERO (0).**
No active REST controller, Express middleware, business service, PostgreSQL repository, GraphQL schema/resolver, or seed module executes MongoDB queries or imports `mongoose` at runtime.

- **Retained Compatibility Strings/Validators (Database-Agnostic):**
  - `src/utils/pgRepositoryUtils.js` (`allocateTransitionalMongoId()` — uses Node.js `crypto.randomBytes(12).toString('hex')`, zero `mongoose` dependency).
  - `src/utils/objectId.js` (`isValidObjectId`, `assertObjectId` — dependency-free `/^[0-9a-f]{24}$/` validator).
  - `src/middleware/validateMiddleware.js` (`validateObjectIdParam` — delegates to `assertObjectId()`).
  - `src/middleware/sanitizeMiddleware.js` (strips `$`-prefixed and dotted object keys as generic input hardening; comment mentions NoSQL operator keys).
  - External 24-hex compatibility column `legacy_mongo_id` in PostgreSQL identity, curriculum, enrollment, progress, and quiz tables remains intentionally preserved to maintain existing public API & `learnx-mfe` ID contracts.

### B. Legacy MongoDB Infrastructure & Configuration (To Remove in Phase 5C)
| File | Current Usage | Classification | Action |
|---|---|---|---|
| `learnx-api/src/config/database.js` | `connectDatabase`, `disconnectDatabase`, `detectTransactionSupport`, `isReplicaSetSupported` using `mongoose` | Obsolete Infrastructure | **Delete** |
| `learnx-api/src/config/env.js` | Defines `MONGO_URI` in `envSchema` (`L27`) | Obsolete Config | **Remove `MONGO_URI`** |
| `learnx-api/.env.example` | Documents `MONGO_URI` (`L14–16`) | Obsolete Config Template | **Remove `MONGO_URI`** |
| `learnx-api/.env` | Contains `MONGO_URI` and `REQUIRE_TRANSACTIONS` lines | Local Dev Env | Clean obsolete keys safely |
| `learnx-api/package.json` | `"mongoose": "^8.10.0"`, description referencing MongoDB, and `db:migrate:users` / `db:migrate:curriculum` / `db:migrate:progress-quizzes` scripts | Package & Script Metadata | **Uninstall `mongoose`**, remove backfill scripts, update description |

### C. Obsolete Mongoose Domain Models & Transform Helpers (To Remove in Phase 5C)
| File | Collection | Constant Status | Action |
|---|---|---|---|
| `learnx-api/src/modules/auth/user.model.js` | `users` | Re-exports `identity.constants.js` | **Delete** |
| `learnx-api/src/modules/subjects/subject.model.js` | `subjects` | Re-exports `subject.constants.js` | **Delete** |
| `learnx-api/src/modules/topics/topic.model.js` | `topics` | No runtime imports | **Delete** |
| `learnx-api/src/modules/questions/question.model.js` | `questions` | Re-exports `question.constants.js` | **Delete** |
| `learnx-api/src/modules/resources/resource.model.js` | `resources` | Re-exports `resource.constants.js` | **Delete** |
| `learnx-api/src/modules/enrollments/enrollment.model.js` | `enrollments` | Re-exports `enrollment.constants.js` | **Delete** |
| `learnx-api/src/modules/progress/lessonProgress.model.js` | `lessonprogresses` | No runtime imports | **Delete** |
| `learnx-api/src/modules/quizzes/quizAttempt.model.js` | `quizattempts` | No runtime imports | **Delete** |
| `learnx-api/src/utils/mongooseOptions.js` | Schema transform helper (`toJSON`/`toObject`) | Imported only by 7 `*.model.js` files above | **Archive/Remove** (not needed once models are removed) |

### D. Historical Migration Tooling & Migration Tests (To Archive in Phase 5C)
| File | Purpose | Action |
|---|---|---|
| `learnx-api/src/database/scripts/migrateUsers.js` | Phase 2 MongoDB→PostgreSQL users backfill | Archive outside `learnx-api/src/` under `docs/architecture/phase-5/archive/mongodb-migration-tooling/` |
| `learnx-api/src/database/scripts/migrateCurriculumAndEnrollments.js` | Phase 3 MongoDB→PostgreSQL curriculum & enrollments backfill | Archive under `docs/architecture/phase-5/archive/mongodb-migration-tooling/` |
| `learnx-api/src/database/scripts/migrateProgressAndQuizzes.js` | Phase 4 MongoDB→PostgreSQL progress & quiz backfill | Archive under `docs/architecture/phase-5/archive/mongodb-migration-tooling/` |
| `learnx-api/tests/helpers/replicaSetHelper.js` | Ephemeral `mongod --replSet rs0` test harness | Archive under `docs/architecture/phase-5/archive/mongodb-migration-tooling/` |
| `learnx-api/tests/phase2.identity-migration.test.js` | Historical Phase 2 MongoDB→PG migration verification | Archive under `docs/architecture/phase-5/archive/mongodb-migration-tooling/` |
| `learnx-api/tests/phase3.curriculum-enrollment-migration.test.js` | Historical Phase 3 MongoDB→PG migration verification | Archive under `docs/architecture/phase-5/archive/mongodb-migration-tooling/` |
| `learnx-api/tests/phase4.progress-quiz-migration.test.js` | Historical Phase 4 MongoDB→PG migration verification | Archive under `docs/architecture/phase-5/archive/mongodb-migration-tooling/` |

### E. Active Test & E2E Dependencies Requiring Phase 5C Updates
| File | Current Coupling | Action |
|---|---|---|
| `learnx-api/tests/phase5b.mongodb-independence.test.js` | Imports `mongoose` solely to assert `mongoose.connection.readyState === 0` (`L1, L14, L29, L160`) | Remove `import mongoose` (assert PostgreSQL independence without importing removed package) |
| `learnx-mfe/e2e/global-setup.mjs` | Imports `replicaSetHelper.js` and `database.js` (`connectDatabase`/`disconnectDatabase`) and sets `MONGO_URI`/`REQUIRE_TRANSACTIONS` | Update to initialize isolated `learnx_test` PostgreSQL migrations + `seedDemoAccounts`/`seedCurriculum` and close PG pool on teardown |

### F. Documentation & Descriptive Comments
- `README.md`, `ARCHITECTURE.md`, `API_DOCUMENTATION.md`, `TESTING.md`, `MIGRATION.md`, `learnx-api/README.md`, `learnx-mfe/README.md` still describe MongoDB / Mongoose / replica-set prerequisites and test harnesses. Update to reflect PostgreSQL (`pg`) as the sole supported database.
- `learnx-mfe/packages/shared/src/services/apiClient.js`, `models.js`, `QuizPage.test.jsx` contain descriptive comments referencing MongoDB ObjectId compatibility or Express/MongoDB; clean misleading comments without altering string-ID contracts.
- Legacy reference folder `assig2/` (Spring Boot) remains untouched as out of scope.
- CI workflows: None exist (`.github/` directory does not exist). `docker-compose.yml` is already PostgreSQL-only (`postgres:16-alpine`).

---

## 2. Live Pre-Retirement Database Inspection & Critical Pre-Gate Finding

Direct read-only inspection prior to any Phase 5C change revealed:
1. **MongoDB `learnx` (`127.0.0.1:27017`):** `mongod.exe` is running with all 8 collections intact:
   - `users: 4`, `subjects: 2`, `topics: 10`, `questions: 10`, `resources: 9`, `enrollments: 2`, `lessonprogresses: 9`, `quizattempts: 3` (49 documents total).
2. **PostgreSQL `learnx` (`localhost:5432`):** Migrations `0001`–`0005` are all applied (`pgmigrations` rows `1..5`), **but all 11 application tables currently report `0` rows** (`users: 0` through `lesson_resource_completions: 0`), while `learnx_test` holds test data (`users: 1`, other tables `0`).
3. **Backup Tooling Check:** Only `mongod.exe` and `mongos.exe` are installed in `C:\Program Files\MongoDB\Server\9.0\bin`; MongoDB Database Tools (`mongodump.exe` / `mongorestore.exe`) are not installed on this workstation, and no prior MongoDB dump archive exists in the repository.

### Mandatory Action Before Retirement
Before deleting `*.model.js`, `database.js`, or `migrate*.js`, Phase 5C must execute the **Backup & Parity Gate**:
1. Capture a complete archival backup of live MongoDB `learnx` (using `mongodb`/`BSON`/`EJSON` serialization from the currently installed driver into a timestamped archive with SHA-256 checksums, plus verify round-trip restorability into an isolated temporary check database `learnx_backup_verify` before dropping only that temporary check DB).
2. Execute the existing idempotent backfill pipeline (`db:migrate:users`, `db:migrate:curriculum`, `db:migrate:progress-quizzes`) against `learnx` PostgreSQL and re-verify source-to-target parity (`4, 2, 10, 10, 9, 2, 9, 3`) + idempotent second run (`inserted: 0`, `verified: true`).
3. Keep the original MongoDB `learnx` database and the created archival backup intact (never delete them).
4. Record explicitly that staging and production environments are inaccessible from this workstation, so staging/production backup & parity remain unverified externally.
