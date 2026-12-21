# Phase 4 — Final Report (`LessonProgress` & `QuizAttempt` Migration)

**Status:** Complete & Verified (Phase 5 not started)  
**Target Database Architecture:** PostgreSQL is now the sole runtime source of truth for `Users`, `Subjects`, `Topics`, `TopicPrerequisites`, `Questions`, `Resources`, `Enrollments`, `LessonProgress` (+ `LessonResourceCompletions`), and `QuizAttempts` (+ `QuizAttemptTopicScores`, `QuizAttemptQuestionResults`).

---

## 1. Acceptance Criteria Status

| Requirement | Status | Evidence Summary |
|---|---|---|
| Sole PostgreSQL runtime source of truth for `LessonProgress` & `QuizAttempt` | Met | `Select-String` across runtime `learnx-api/src/` confirms zero remaining `lessonProgress.model` or `quizAttempt.model` imports; all 7 core runtime modules query PostgreSQL repositories |
| Complete historical quiz snapshots & immutability | Met | `quiz_attempt_question_results` stores `question_text` & `options`; DB triggers (`0004` + `0005`) block arbitrary `UPDATE`, direct `DELETE`, and premature pointer nullification while permitting FK `ON DELETE SET NULL`; REST/GraphQL/UI prefer stored snapshots |
| Composite referential integrity & topic/subject consistency | Met | `uq_enrollments_id_student_subject`, `uq_resources_id_topic`, `uq_questions_id_subject`, composite FKs on `lesson_progress` & `lesson_resource_completions`, plus SQL constraint tests passing |
| Deterministic transaction locking & concurrency | Met | `withPgTransaction` acquires parent `enrollments` row lock first (`lockByIdForUpdate`), reloads authoritative post-lock `completedAt` inside `recalculateEnrollmentStatus`, and locks ascending topic UUIDs |
| Subject delete cascade rule preserved & tested | Met | `quiz_attempts.subject_id ON DELETE CASCADE` verified in `phase4.hardening-verification.test.js` and `phase4.progress-quiz-repositories.test.js` |
| Idempotent backfill & MongoDB preservation | Met | `db:migrate:progress-quizzes` verified idempotent on `learnx` (`sourceCounts: { lessonProgress: 9, quizAttempts: 3 }`, rerun `inserted: 0, skipped: 9/3`, `verified: true`); MongoDB docs preserved |
| Untouched infrastructure & legacy compatibility | Met | `connectDatabase()`, `/api/health`, `/api/health/ready`, auth JWT/cookies, and `users.legacy_mongo_id` unchanged |
| Automated test suites & production builds | Met | Backend `19/19` files (`99/99` tests); Frontend `17/17` files (`107/107` tests); MFE builds (`admin`, `student`, `host`) succeeded |

---

## 2. Live Development Database Snapshot After Phase 4

Verified against PostgreSQL `learnx` (Applied migrations: `0001_initial_infrastructure` through `0005_quiz_immutability_and_delete_hardening`, Pending: `0`):

- `users`: 4
- `subjects`: 2
- `topics`: 10 (`topic_prerequisites`: 7)
- `questions`: 10
- `resources`: 9
- `enrollments`: 2
- `lesson_progress`: 9 (`lesson_resource_completions`: 5)
- `quiz_attempts`: 3 (`quiz_attempt_topic_scores`: 10, `quiz_attempt_question_results`: 11)

---

## 3. Rollback & Operational Notes

1. **Rollback Procedure (Pre-Cutover / Test DB):** `npm --prefix learnx-api run db:migrate:down` reverts `0005` cleanly (`down` restores `0004` functions and drops the 3 `BEFORE DELETE` triggers); reverting `0004` drops Phase 4 triggers, child tables, `quiz_type`, and parent composite unique constraints. Never run destructive `down` migrations against active production data without snapshot backup.
2. **Least-Privilege Runtime Role Boundary:** While triggers guard against direct `UPDATE`/`DELETE` in all environments, production deployments should additionally configure a non-owner runtime database role granted `SELECT, INSERT` (no `UPDATE`, `DELETE`, or `TRUNCATE`) on `quiz_attempts`, `quiz_attempt_topic_scores`, and `quiz_attempt_question_results`.
3. **Legacy Pre-Migration Detached Attempts:** Historical MongoDB quiz attempts whose live question was deleted *before* Phase 4 backfill retain nullable `question_text = NULL` and `options = NULL` intentionally without fabrication; both `QuizAttemptDetailsPage.jsx` and `StudentAttemptDetailsPage.jsx` display `(historical content unavailable)` cleanly.
4. **Remaining MongoDB Footprint:** MongoDB connection management, Mongoose models for migrated collections, and legacy ObjectId route/payload contracts remain intact until Phase 5 / cleanup per the gradual migration plan.
