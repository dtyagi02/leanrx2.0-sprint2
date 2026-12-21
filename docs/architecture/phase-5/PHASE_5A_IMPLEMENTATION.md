# Phase 5A — Runtime Mongoose Decoupling Implementation

**Status:** Complete & Verified (Phase 5B has not started)

---

## 1. Changes Applied

### 1.1 Dependency-Free Domain Constants Modules Created
- `learnx-api/src/modules/enrollments/enrollment.constants.js` (`ENROLLMENT_STATUSES`)
- `learnx-api/src/modules/subjects/subject.constants.js` (`SUBJECT_DIFFICULTIES`)
- `learnx-api/src/modules/questions/question.constants.js` (`QUESTION_DIFFICULTIES`)
- `learnx-api/src/modules/resources/resource.constants.js` (`RESOURCE_TYPES`)

### 1.2 Runtime & Model Re-Export Updates
- Updated active runtime services, repositories, and Zod schemas to import constants from `*.constants.js` instead of `*.model.js`:
  - `src/modules/analytics/analytics.service.js`
  - `src/modules/enrollments/enrollment.repository.js`
  - `src/modules/progress/progress.service.js`
  - `src/modules/topics/topic.service.js`
  - `src/modules/subjects/subject.schema.js`
  - `src/modules/topics/topic.schema.js`
  - `src/modules/questions/question.schema.js`
  - `src/modules/resources/resource.schema.js`
  - `tests/helpers/pgCurriculumTestHelper.js`
- Updated Mongoose models (`enrollment.model.js`, `subject.model.js`, `topic.model.js`, `question.model.js`, `resource.model.js`) to import and re-export the exact frozen constants so existing backfill scripts and migration tests continue working from a single source of truth.

### 1.3 Dependency-Free 24-Hex ObjectId Compatibility Helpers
- `learnx-api/src/utils/pgRepositoryUtils.js`: replaced `import mongoose` and `new mongoose.Types.ObjectId().toHexString()` inside `allocateTransitionalMongoId()` with Node built-in `crypto.randomBytes(12).toString('hex')`.
- `learnx-api/src/modules/identity/identity.service.js`: removed `import mongoose` and duplicate helper definition, re-exporting `allocateTransitionalMongoId` directly from `../../utils/pgRepositoryUtils.js`.
- `learnx-api/src/utils/objectId.js`: replaced `import mongoose` with strict regex `/^[0-9a-f]{24}$/` inside `isValidObjectId()`, preserving exact lowercase 24-hex validation and `assertObjectId()` error contract.

### 1.4 Dead Code Removal (Verified Unused in Runtime/Scripts/Config)
- Deleted `learnx-api/src/modules/auth/auth.routes.js`
- Deleted `learnx-api/src/modules/auth/auth.controller.js`
- Deleted `learnx-api/src/modules/auth/auth.service.js`
- Deleted `learnx-api/src/utils/transaction.js`
- Updated `learnx-api/tests/phase1.seeder-utils.test.js` to drop the obsolete `withTransaction` test case while keeping `seedDemoAccounts`, `loadEnv`, and `ObjectId helpers` checks intact (`withPgTransaction` remains the sole active transaction abstraction).
- Fixed a test timestamp tie discovered in `learnx-api/tests/phase4.analytics-admin.test.js` (`attemptedAt: twelveHoursAgo` on attempt 4 instead of colliding with attempt 3's `oneDayAgo` under random UUID v4 sorting).

### 1.5 Added Phase 5A Unit Test Suite
- `learnx-api/tests/phase5a.runtime-decoupling.test.js` (3 tests): verifies frozen domain constants + model re-export identity, `allocateTransitionalMongoId()` format/uniqueness/UUID separation across 50 samples, and `isValidObjectId` / `assertObjectId` case, length, non-hex, and UUID rejection.

---

## 2. Verification Results

- **Static Runtime Dependency Check (`Select-String` across `learnx-api/src` excluding `server.js`, `database.js`, `health.routes.js`, `migrate*.js`, `*.model.js`, `mongooseOptions.js`):** Zero `mongoose`, `*.model.js`, or deleted-file imports remain in active services, repositories, schemas, controllers, middleware, seeders, or utilities.
- **Backend Test Suite (`npm --prefix learnx-api test`):** **20/20** test files passed (**101/101** tests passed, 0 failed, 0 skipped).
- **Frontend Test Suite (`npm --prefix learnx-mfe run test:run`):** **17/17** test files passed (**107/107** tests passed, 0 failed, 0 skipped).
- **Frontend Production Builds (`build:admin`, `build:student`, `build:host`):** All 3 Vite builds succeeded (exit code `0`).

---

## 3. Remaining MongoDB Dependencies (Deferred to Phases 5B & 5C)

- `learnx-api/src/server.js`, `src/config/database.js`, `src/config/env.js` (`MONGO_URI`, `REQUIRE_TRANSACTIONS`)
- `learnx-api/src/modules/health/health.routes.js` (`/api/health` and `/api/health/ready`)
- `learnx-api/package.json` (`"mongoose": "^8.10.0"`)
- Legacy Mongoose schemas (`*.model.js`), `src/utils/mongooseOptions.js`, and historical backfill scripts (`migrateUsers.js`, `migrateCurriculumAndEnrollments.js`, `migrateProgressAndQuizzes.js`)
- 15/20 backend test files (+ `tests/helpers/replicaSetHelper.js`) still calling `connectDatabase()` or using MongoDB sources for migration tests.
