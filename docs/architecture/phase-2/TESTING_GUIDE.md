# Phase 2 — Identity Migration Testing Guide

## 1. Test Isolation Guarantees

- **PostgreSQL Isolation**: `getPgPool()` automatically resolves `buildTestPostgresPoolConfig()` (`learnx_test`) whenever `NODE_ENV === 'test'`, enforcing `assertTestDatabaseName()` so test runs can never write to or truncate the development database (`learnx`).
- **MongoDB Isolation**: Each integration test suite uses its own isolated MongoDB test URI or isolated in-memory replica set (`startTestReplicaSet`) alongside `clearPgUsers()` in `beforeEach` (`TRUNCATE TABLE users RESTART IDENTITY CASCADE` on `learnx_test`).
- **Migration Tests**: [`tests/phase2.identity-migration.test.js`](../../../learnx-api/tests/phase2.identity-migration.test.js) uses an isolated test MongoDB (`learnx_test_phase2_identity_mig`) and PostgreSQL `learnx_test`, never touching development user data.

---

## 2. Running Test Suites

### Run Full Backend Test Suite (PostgreSQL + MongoDB)
```bash
npm --prefix learnx-api test
```

### Run Phase 2 Specific Tests
```bash
npx --prefix learnx-api vitest run tests/phase2.identity-repository.test.js tests/phase2.identity-migration.test.js tests/phase1.auth-health.test.js tests/phase1.seeder-utils.test.js
```

### Run Frontend Tests
```bash
npm --prefix learnx-mfe run test:run
```

---

## 3. Coverage Inventory for Phase 2

1. **Repository Integration Tests ([`tests/phase2.identity-repository.test.js`](../../../learnx-api/tests/phase2.identity-repository.test.js))**:
   - UUID generation on `createUser`, lowercase `username` normalization, `passwordHash` omission on default reads.
   - Separate validator enforcement (`findById` rejects ObjectIds, `findByLegacyMongoId` rejects UUIDs).
   - `findByUsername` (`includePasswordHash` toggle), missing record `null` returns.
   - `409 Conflict` enforcement for case-insensitive duplicate usernames and duplicate `legacy_mongo_id`.
   - `updateUserById`, `incrementTokenVersionById`, `setBlockedStatusByLegacyMongoId`, and `withPgTransaction` rollback verification.
2. **Migration & Compatibility Tests ([`tests/phase2.identity-migration.test.js`](../../../learnx-api/tests/phase2.identity-migration.test.js))**:
   - Full backfill preserving `passwordHash`, `role`, `blocked`, `tokenVersion`, timestamps, and `legacy_mongo_id` while generating PostgreSQL UUIDs.
   - Source/destination count verification and non-deletion of source MongoDB `users` documents.
   - Safe repeatable execution (`skippedExistingCount` on rerun, zero duplicate rows).
   - Fail-fast abort with zero partial PostgreSQL commits when invalid records exist.
   - Pre-cutover JWT cookie compatibility (`sub`-only ObjectId token) and post-cutover PostgreSQL registration interacting seamlessly with MongoDB `Enrollment` records (with 0 Mongo `User` writes).
3. **Auth & Security Regression ([`tests/phase1.auth-health.test.js`](../../../learnx-api/tests/phase1.auth-health.test.js), [`tests/phase6.security.test.js`](../../../learnx-api/tests/phase6.security.test.js))**:
   - Register, login, `/api/auth/me`, logout `token_version` revocation, blocked login `403`, mid-session block revocation `401`/`403`, RBAC guards, rate limiting, CSRF origin protection, NoSQL injection sanitization, IDOR across students.
4. **Cross-Domain Business Regression (`phase2`–`phase4`, `phase7`)**:
   - Curriculum CRUD & atomic cascades, enrollments & content access control, lesson/topic/subject progress, quiz grading & rollbacks, student analytics, admin roster/student oversight/block/unblock/reports (`admin.service.js`), and `studentWorkspace` GraphQL query (`phase7.graphql-workspace.test.js`).
