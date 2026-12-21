# Phase 4 — Testing & Verification Guide

---

## 1. Test Commands

- **Complete Backend Suite (sequential execution via `learnx-api/vitest.config.js`):**
  ```bash
  npm --prefix learnx-api test
  ```
- **Complete Frontend Suite (`learnx-mfe`):**
  ```bash
  npm --prefix learnx-mfe run test:run
  ```
- **Production Frontend Builds (`admin`, `student`, `host`):**
  ```bash
  npm --prefix learnx-mfe run build
  ```
- **Migration Lifecycle Check (`learnx_test`):**
  ```bash
  npm --prefix learnx-api run db:migrate:status -- --test
  npm --prefix learnx-api run db:migrate:down -- --test
  npm --prefix learnx-api run db:migrate:status -- --test
  npm --prefix learnx-api run db:migrate -- --test
  npm --prefix learnx-api run db:migrate:status -- --test
  ```
- **Idempotent Backfill Execution (Dev):**
  ```bash
  npm --prefix learnx-api run db:migrate:progress-quizzes
  ```

---

## 2. Phase 4 Automated Test Coverage

### 2.1 New Phase 4 Backend Suites
- `learnx-api/tests/phase4.progress-quiz-repositories.test.js` (4 tests)
  - Composite FK integrity on `lesson_progress` (`fk_lp_enrollment_student_subject`, `fk_lp_topic_subject`) and same-topic `lesson_resource_completions` (`fk_lrc_progress_topic`, `fk_lrc_resource_topic`), plus resource delete cascading completions only.
  - Database-level `BEFORE UPDATE` & `BEFORE DELETE` immutability triggers rejecting arbitrary updates, manual SQL `SET topic_id = NULL` / `SET question_id = NULL` while parents exist, and direct `DELETE` on `quiz_attempts`, `quiz_attempt_topic_scores`, and `quiz_attempt_question_results`, while permitting `ON DELETE SET NULL` when a `Question` or `Topic` is deleted and intentional `ON DELETE CASCADE` when a `Subject` is deleted.
  - Concurrency safety across parallel `completeResource()` calls and parallel `submitQuizAttempt()` calls inside PostgreSQL transactions.
  - Enrollment `completedAt` timestamp preservation across repeated/concurrent completions and reset (`null`) when reopened via a new incomplete topic.
- `learnx-api/tests/phase4.progress-quiz-migration.test.js` (2 tests)
  - Idempotent backfill from MongoDB `lessonprogresses` & `quizattempts`, filtering stale deleted `completedResourceIds`, populating historical `question_text`/`options` when live questions exist, preserving `null` snapshots without fabrication when questions were previously deleted, keeping source MongoDB documents untouched, and protecting historical REST/GraphQL review output after live question edits.
  - Atomic rollback/abort when orphaned progress documents exist.

### 2.2 Adapted PostgreSQL Integration & Regression Suites
- `learnx-api/tests/phase3.progress-transactions.test.js` (6 tests): PostgreSQL progress tracking, rollback verification, and converted standalone-MongoDB atomicity & concurrent resource completion checks.
- `learnx-api/tests/phase4.quiz-grading-progress.test.js` (5 tests): Server-side quiz grading, additive snapshot assertions (`question`, `options`), atomic rollback, and concurrent submission atomicity independent of MongoDB replica sets.
- `learnx-api/tests/phase4.analytics-admin.test.js` (3 tests): Student analytics mastery/trends/review-due dates and admin student oversight & reporting against PostgreSQL repositories.
- `learnx-api/tests/phase4.hardening-verification.test.js` (5 tests): Topic delete recalculation & snapshot preservation, subject delete cascade, `activeStudents` semantics, Java score rounding, and mid-transaction `progressRepository.updateTopicState` rollback.
- `learnx-api/tests/phase3.enrollment-auth.test.js` (5 tests), `phase3.curriculum-enrollment-migration.test.js` (2 tests), `phase6.security.test.js` (4 tests), `phase7.graphql-workspace.test.js` (6 tests).

### 2.3 Frontend Snapshot & Contract Suites (`learnx-mfe`)
- `learnx-mfe/packages/shared/src/services/graphqlService.test.js` (5 tests): Verifies `question` and `options` are queried and normalized on `attempts[].questionResults` while `StudentQuestion` still never requests `correctAnswer` or `explanation`.
- `learnx-mfe/apps/student/src/pages/QuizAttemptDetailsPage.test.jsx` (11 tests): Verifies historical snapshot priority over edited/deleted live questions plus unavailable-content fallback for legacy attempts missing snapshots.
- `learnx-mfe/apps/admin/src/pages/AdminPages.test.jsx` (4 tests): Verifies admin `StudentAttemptDetailsPage` snapshot priority over mutated live questions plus unavailable-content fallback.

---

## 3. Observed Latest Verification Results

- **Backend (`npm --prefix learnx-api test`):** 19 test files passed (19), 99 tests passed (99), 0 failed, 0 skipped.
- **Frontend (`npm --prefix learnx-mfe run test:run`):** 17 test files passed (17), 107 tests passed (107), 0 failed, 0 skipped.
- **Frontend Production Builds (`build:admin`, `build:student`, `build:host`):** All 3 succeeded (`exit 0`).
- **Important Runner Note:** Always run multi-file backend tests from `learnx-api` (`npm --prefix learnx-api test`) so `learnx-api/vitest.config.js` (`fileParallelism: false`) applies; running multiple files concurrently against the shared `learnx_test` schema outside `learnx-api` will race on `TRUNCATE TABLE ... CASCADE`.
