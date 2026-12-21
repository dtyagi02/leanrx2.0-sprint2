# Phase 3 — Curriculum & Enrollment Backfill Guide

## 1. Command & Script

- Script: [`migrateCurriculumAndEnrollments.js`](../../../learnx-api/src/database/scripts/migrateCurriculumAndEnrollments.js)
- Package command: `npm --prefix learnx-api run db:migrate:curriculum` (pass `--test` for `learnx_test` + `MONGO_TEST_URI`).

---

## 2. Topological Dependency & Pre-Validation

`validateSourceCurriculumAndEnrollments()` reads all 5 source MongoDB collections (`subjects`, `topics`, `questions`, `resources`, `enrollments`) **before** any PostgreSQL transaction starts and verifies:

1. Valid 24-hex `_id`s and timestamps across every record.
2. Case-insensitive uniqueness within `subjects`, within `topics` per subject, and within `resources` per topic, plus unique `(studentId, subjectId)` enrollments.
3. Parent referential integrity:
   - `Topic.subjectId` exists in valid `Subject` records.
   - `Question.subjectId` and `Question.topicId` exist, and `question.subjectId === topic.subjectId`.
   - `Resource.topicId` exists in valid `Topic` records.
   - `Enrollment.studentId` resolves via `identityRepository.findManyByLegacyMongoIds` to an existing PostgreSQL `users.id` UUID, and `Enrollment.subjectId` exists in valid `Subject` records.
4. Any rejected record (`invalid`, `duplicate`, or `orphan`) aborts execution immediately with `.report` details—never silently skipping or writing partial rows.

---

## 3. Transactional Execution, Idempotency & Verification

Inside `withPgTransaction`:
1. Inserts `subjects` (storing MongoDB `_id` into `legacy_mongo_id`).
2. Inserts `topics` mapping `subjectId` -> PostgreSQL `subjects.id` UUID.
3. Executes second pass `syncTopicPrerequisites()` to populate normalized `topic_prerequisites(topic_id, prerequisite_topic_id)` join edges.
4. Inserts `questions` and `resources` mapped to PostgreSQL UUID foreign keys.
5. Inserts `enrollments` mapped to PostgreSQL `users.id` and `subjects.id` UUIDs.
6. Calls `verifyMigratedData()` inside the same transaction prior to `COMMIT`, comparing counts and field/FK integrity across all 5 tables.

Re-running `db:migrate:curriculum` skips already-migrated rows via `findByLegacyMongoId` (`skipped`) while re-verifying all migrated records and keeping MongoDB source documents intact.

---

## 4. Rollback Instructions

- Original MongoDB collections (`subjects`, `topics`, `questions`, `resources`, `enrollments`, `users`) remain untouched during Phase 3.
- To roll back PostgreSQL schema in an empty/test database: `npm --prefix learnx-api run db:migrate:down` reverts `0003_curriculum_and_enrollments.sql`.
- If rolling back code in production after post-cutover PostgreSQL-only writes, redeploy previous revision only after reconciling/exporting any new PostgreSQL subjects, topics, questions, resources, or enrollments created post-cutover.
