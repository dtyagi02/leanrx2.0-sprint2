# Phase 2 — Identity & Authentication Migration Report

## 1. Summary

Phase 2 successfully migrated the **Identity and Authentication** domain from MongoDB (`users` collection) to **PostgreSQL (`users` table)** as the sole authoritative source of truth, while leaving all unmigrated business domains (`subjects`, `topics`, `questions`, `resources`, `enrollments`, `lessonprogresses`, `quizattempts`, and GraphQL `studentWorkspace`) operational in MongoDB.

Zero changes were made to the REST `/api/auth/*` contracts, HttpOnly cookie settings, security middleware stack, frontend applications, or unmigrated MongoDB collections.

---

## 2. Architectural Changes

### Schema & Migrations
- Created [`0002_identity_users.sql`](../../../learnx-api/src/database/migrations/0002_identity_users.sql) defining `user_role` ENUM (`STUDENT`, `ADMIN`), `users` (`id UUID PRIMARY KEY DEFAULT gen_random_uuid()`, unique nullable `legacy_mongo_id VARCHAR(24)`, case-insensitive unique `username`, `name`, `password_hash`, `role`, `blocked`, `token_version`, timestamps), and the `set_updated_at()` trigger.
- Hardened [`src/config/postgres.js`](../../../learnx-api/src/config/postgres.js) so `getPgPool()` automatically enforces `buildTestPostgresPoolConfig()` (`learnx_test`) whenever `NODE_ENV === 'test'`.

### Repository Pattern & Identity Module
Organized under [`learnx-api/src/modules/identity/`](../../../learnx-api/src/modules/identity/):
- [`identity.constants.js`](../../../learnx-api/src/modules/identity/identity.constants.js): `ROLES`, `BCRYPT_ROUNDS`, `AUTH_COOKIE_MAX_AGE_MS`.
- [`identity.validation.js`](../../../learnx-api/src/modules/identity/identity.validation.js): `registerSchema`, `loginSchema`, and PostgreSQL `assertUuid` / `isValidUuid`.
- [`identity.mapper.js`](../../../learnx-api/src/modules/identity/identity.mapper.js): `mapUserRow`, `getExternalUserId`, `toAuthResponse`, `toAuthenticatedUser`.
- [`identity.repository.js`](../../../learnx-api/src/modules/identity/identity.repository.js): Exclusively owns all parameterized SQL queries (`$1`, `$2`, ...) using `pg` and `withPgTransaction` executors, separating UUID lookups (`findById`, `updateUserById`, `incrementTokenVersionById`, `setBlockedStatusById`) from ObjectId bridge lookups (`findByLegacyMongoId`, `findManyByLegacyMongoIds`, `incrementTokenVersionByLegacyMongoId`, `setBlockedStatusByLegacyMongoId`).
- [`identity.service.js`](../../../learnx-api/src/modules/identity/identity.service.js): Registration, credential login (`bcryptjs`), blocked check, token issuing (`sub`, `pgUserId`, `role`, `tokenVersion`), dual-path JWT verification (`resolveUserFromJwtPayload`), and logout token-version revocation (`revokeSessionFromToken`).
- [`identity.controller.js`](../../../learnx-api/src/modules/identity/identity.controller.js) & [`identity.routes.js`](../../../learnx-api/src/modules/identity/identity.routes.js): Express HTTP routing & rate limiting for `/api/auth`.

### Cutover Scope
- [`app.js`](../../../learnx-api/src/app.js): Mounted `createIdentityRouter` on `/api/auth`.
- [`authMiddleware.js`](../../../learnx-api/src/middleware/authMiddleware.js): Loads live identity from PostgreSQL via `resolveUserFromJwtPayload`.
- [`adminSeeder.js`](../../../learnx-api/src/seed/adminSeeder.js): Seeds missing demo accounts solely in PostgreSQL.
- [`admin.service.js`](../../../learnx-api/src/modules/admin/admin.service.js): Reads student roster, counts, detail accounts, and toggles block/token-version revocation solely via PostgreSQL `identityRepository`.
- [`analytics.service.js`](../../../learnx-api/src/modules/analytics/analytics.service.js): Loads student profile from PostgreSQL `identityRepository` while keeping `Enrollment`/`LessonProgress`/`QuizAttempt` aggregations in MongoDB.
- [`enrollment.service.js`](../../../learnx-api/src/modules/enrollments/enrollment.service.js): Replaces `User.findById` and Mongoose `.populate('studentId')` with batch `identityRepository.findManyByLegacyMongoIds` (single `ANY($1::varchar[])` PostgreSQL query).
- Retained [`src/modules/auth/user.model.js`](../../../learnx-api/src/modules/auth/user.model.js) strictly as the untouched backup/reference schema for MongoDB backfill verification (no app runtime writes).

---

## 3. Data Migration & Verification Results

Backfill script [`src/database/scripts/migrateUsers.js`](../../../learnx-api/src/database/scripts/migrateUsers.js) (`npm --prefix learnx-api run db:migrate:users`) was run against the local `learnx` database:
- First run: `sourceCount: 4`, `destinationCountBefore: 0`, `destinationCountAfter: 4`, `insertedCount: 4`, `skippedExistingCount: 0`, `verifiedCount: 4`, `verified: true`.
- Idempotent re-run: `sourceCount: 4`, `destinationCountBefore: 4`, `destinationCountAfter: 4`, `insertedCount: 0`, `skippedExistingCount: 4`, `verifiedCount: 4`, `verified: true`.
- Source MongoDB `users` collection remains preserved with all 4 records intact.

---

## 4. Test Verification

- **Backend (`npm --prefix learnx-api test`)**: `15/15` files passed, `89/89` tests passed (includes new PostgreSQL repository tests, repeatable migration/backfill + JWT compatibility tests, auth/security suites, curriculum, enrollments, progress, quiz grading, analytics/admin, and GraphQL `studentWorkspace`).
- **Frontend (`npm --prefix learnx-mfe run test:run`)**: `17/17` files passed, `103/103` tests passed with zero frontend changes required.

---

## 5. Known Transitional Limitations & Phase 3 Readiness

- `users.legacy_mongo_id` carries a valid 24-hex ObjectId compatibility key for unmigrated MongoDB foreign references (`Enrollment`, `LessonProgress`, `QuizAttempt`, and `validateObjectIdParam` routes) until those business domains migrate to PostgreSQL UUID foreign keys in subsequent phases.
- **Phase 3 Readiness**: Ready for Curriculum & Enrollment PostgreSQL migration (`subjects`, `topics`, `topic_prerequisites`, `questions`, `resources`, `enrollments`) once approved.
