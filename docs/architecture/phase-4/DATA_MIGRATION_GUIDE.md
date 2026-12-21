# Phase 4 — Data Migration & Idempotent Backfill Guide

**Migration CLI Script:** `learnx-api/src/database/scripts/migrateProgressAndQuizzes.js`  
**NPM Script:** `npm --prefix learnx-api run db:migrate:progress-quizzes`

---

## 1. Prerequisites & Ordering

Run PostgreSQL schema migrations and earlier backfills in sequence before executing Phase 4 backfill:

1. Ensure schema migrations `0001` through `0004` are applied (`npm --prefix learnx-api run db:migrate`).
2. Ensure Phase 2 identity backfill (`migrateUsers`) has populated `users` with `legacy_mongo_id`.
3. Ensure Phase 3 curriculum & enrollment backfill (`migrateCurriculumAndEnrollments`) has populated `subjects`, `topics`, `resources`, `questions`, and `enrollments` with `legacy_mongo_id`.
4. Run Phase 4 backfill:
   - Development: `npm --prefix learnx-api run db:migrate:progress-quizzes`
   - Test DB: `npm --prefix learnx-api run db:migrate:progress-quizzes -- --test`

---

## 2. Pre-Validation & Integrity Guarantees (`validateSourceProgressAndQuizzes`)

Before starting any PostgreSQL write transaction, `migrateProgressAndQuizzes` reads `lessonprogresses` and `quizattempts` from MongoDB and resolves all PostgreSQL UUID foreign keys:

1. **`lessonprogresses`:**
   - Validates ObjectIds (`_id`, `studentId`, `enrollmentId`, `subjectId`, `topicId`).
   - Resolves `users.id`, `enrollments.id`, `subjects.id`, and `topics.id` in PostgreSQL.
   - Verifies enrollment ownership matches `(studentId, subjectId)` and topic belongs to `subjectId`.
   - Rejects duplicate `(studentId, topicId)` pairs or invalid score bounds (`0..100`).
   - Filters `completedResourceIds` against live PostgreSQL `resources` belonging to that `topicId`; any stale deleted resource IDs are recorded in `staleResourceIdsSkipped` rather than failing the record.
2. **`quizattempts`:**
   - Validates ObjectIds, `quizType` (`SUBJECT` vs `TOPIC`), score bounds (`0..100`), `total >= 1`, and child counts.
   - If the attempt's `topicId` or a `questionResults[].questionId` still exists in PostgreSQL, links the FK (`topic_id`, `question_id`) AND populates `question_text` and `options` from the live PostgreSQL `questions` row if absent on the Mongo document.
   - If a historical `topic` or `question` was already deleted prior to Phase 4 backfill, preserves `topic_id = NULL` / `question_id = NULL` alongside the immutable `original_topic_id` / `original_question_id` and leaves `question_text` / `options` as `NULL` **without fabricating missing content**.
   - Reports detached references in `detachedTopicRefsPreserved` and `detachedQuestionRefsPreserved`.

If `rejected.length > 0`, the script throws before opening a write transaction and leaves PostgreSQL untouched.

---

## 3. Transaction Execution & Verification

- Executes all inserts inside a single `withPgTransaction` boundary (`progressRepository.insertBackfilled` and `quizAttemptRepository.insertBackfilled`).
- Deduplicates strictly by `legacy_mongo_id`, returning `{ status: 'skipped_existing' }` on repeat executions so reruns are idempotent.
- Verifies destination row fields, FK links, completed resource counts, topic scores, and question result counts inside the same transaction prior to `COMMIT`.
- Never deletes or mutates source MongoDB `lessonprogresses` or `quizattempts` documents.
