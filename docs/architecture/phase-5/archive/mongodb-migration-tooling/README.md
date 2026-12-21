# Archived MongoDB-to-PostgreSQL Migration Tooling

**Status:** Frozen Historical Reference (Retired in Phase 5C — Not Part of Active Runtime or Test Execution)

These files were moved out of `learnx-api/src/` and `learnx-api/tests/` during **Phase 5C (Permanent MongoDB & Mongoose Retirement)** once:
1. All 8 business domains migrated to PostgreSQL (`0001`–`0005`).
2. Local archival backup was captured and verified in `backups/mongodb-learnx-2026-12-15T07-20-00Z/`.
3. Idempotent backfill execution on `learnx` PostgreSQL was verified (`users: 4`, `subjects: 2`, `topics: 10`, `topicPrerequisites: 7`, `questions: 10`, `resources: 9`, `enrollments: 2`, `lessonProgress: 9`, `quizAttempts: 3`, `verified: true`, `rejectedCount: 0`).

Because `mongoose` has been uninstalled from `learnx-api/package.json`, these historical files are preserved here strictly as reference artifacts documenting transformation logic, ObjectId-to-UUID mapping rules, and legacy migration test coverage.

## Contents
- `scripts/migrateUsers.js` — Phase 2 identity backfill (`users`).
- `scripts/migrateCurriculumAndEnrollments.js` — Phase 3 backfill (`subjects`, `topics`, `topic_prerequisites`, `questions`, `resources`, `enrollments`).
- `scripts/migrateProgressAndQuizzes.js` — Phase 4 backfill (`lesson_progress`, `lesson_resource_completions`, `quiz_attempts`, `quiz_attempt_topic_scores`, `quiz_attempt_question_results`).
- `utils/mongooseOptions.js` — Legacy Mongoose schema transform helper previously shared across domain models.
- `tests/replicaSetHelper.js` — Ephemeral single-node MongoDB replica set helper used by legacy migration tests.
- `tests/phase2.identity-migration.test.js` — Legacy Phase 2 migration verification suite.
- `tests/phase3.curriculum-enrollment-migration.test.js` — Legacy Phase 3 migration verification suite.
- `tests/phase4.progress-quiz-migration.test.js` — Legacy Phase 4 migration verification suite.
