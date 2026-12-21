# Phase 2 — User Backfill & Cutover Guide

## 1. Purpose

This guide documents how existing MongoDB user records (`users` collection) are backfilled into PostgreSQL `users` safely, repeatably, and without losing sessions, passwords, roles, or relationships to unmigrated MongoDB business documents (`enrollments`, `lessonprogresses`, `quizattempts`).

Script: [`learnx-api/src/database/scripts/migrateUsers.js`](../../../learnx-api/src/database/scripts/migrateUsers.js)
NPM Command: `npm --prefix learnx-api run db:migrate:users`

---

## 2. Pre-Migration Checks

Before writing to PostgreSQL, `validateSourceUsers(rawDocs)` inspects every source MongoDB document:

1. Counts source documents (`sourceCount`) and existing PostgreSQL rows (`destinationCountBefore`).
2. Validates every field:
   - `_id` is a valid 24-character hex ObjectId
   - normalized `username` length is `3..30`
   - `passwordHash` is present (non-empty bcrypt hash)
   - `role` is `'STUDENT'` or `'ADMIN'`
   - `tokenVersion` is a non-negative integer
   - `createdAt` / `updatedAt` are valid dates
3. Detects case-insensitive duplicate usernames across source records.
4. **Fail-fast rule**: If any malformed record or duplicate username exists, the migration throws with a structured `.report` before beginning any PostgreSQL transaction. No rows are silently skipped.

---

## 3. Transactional Execution & Idempotency

Inside `withPgTransaction`:

1. Source users are inserted via `identityRepository.insertBackfilledUser(...)`:
   - Preserves `_id` into `legacy_mongo_id`
   - Generates PostgreSQL `id` (`UUID`) via `gen_random_uuid()`
   - Preserves `username`, `name`, `password_hash`, `role`, `blocked`, `token_version`, `created_at`, `updated_at`
2. If a row with the same `legacy_mongo_id` already exists in PostgreSQL, insertion returns `skipped_existing` so re-running `db:migrate:users` is idempotent.
3. Post-insert verification (`verifyMigratedUsers`) runs inside the transaction before `COMMIT`, checking every migrated user's `id` (UUID validity), `legacyMongoId`, `username`, `passwordHash`, `role`, `blocked`, and `tokenVersion`.
4. Original MongoDB `users` documents are **never deleted or modified** during Phase 2, keeping MongoDB `users` available as an untouched migration backup/reference.

---

## 4. Cutover & Rollback Strategy

### Cutover Sequence (Stages A–F)
1. **Stage A (Schema)**: Apply `0002_identity_users.sql` via `npm --prefix learnx-api run db:migrate`.
2. **Stage B (Repository)**: Deploy [`src/modules/identity/`](../../../learnx-api/src/modules/identity/) parameterized repository (`pg`) + mapper + service.
3. **Stage C (Backfill)**: Execute `npm --prefix learnx-api run db:migrate:users` and verify `sourceCount === verifiedCount` and zero mismatches.
4. **Stage D–E (Switch & Cutover)**: Route `/api/auth`, `authMiddleware.js`, `adminSeeder.js`, `admin.service.js`, `analytics.service.js`, and `enrollment.service.js` reads/writes solely to PostgreSQL `identityRepository`. Stop all writes to MongoDB `User` (zero uncontrolled dual writes).
5. **Stage F (Verification)**: Run full unit, integration, and cross-domain regression tests against isolated test databases (`learnx_test` and test MongoDB).

### Rollback Strategy
Because MongoDB `users` is preserved untouched during Phase 2:
- **If cutover issues arise immediately before PostgreSQL-only signups**: revert application code (`git revert` / redeploy previous revision) to resume reading/writing MongoDB `users`.
- **If new users registered after cutover**: those users exist only in PostgreSQL; export or reconcile new users before any rollback, or remediate forward in PostgreSQL rather than re-enabling dual writes.
- Schema rollback (non-destructive only when empty/test DB): `npm --prefix learnx-api run db:migrate:down` reverts `0002_identity_users`.
