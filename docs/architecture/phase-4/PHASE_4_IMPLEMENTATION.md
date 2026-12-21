# Phase 4 — Implementation Summary (`LessonProgress` & `QuizAttempt`)

**Status:** Complete  
**Sole Source of Truth for Progress & Quiz Attempts:** PostgreSQL (`pg`)

---

## 1. Architectural Highlights

1. **DDL Migrations (`0004_learning_progress_and_quiz_attempts.sql` + `0005_quiz_immutability_and_delete_hardening.sql`):**
   - `0004` pre-validates parent uniqueness before adding `uq_enrollments_id_student_subject`, `uq_resources_id_topic`, and `uq_questions_id_subject`, and creates `quiz_type`, `lesson_progress`, `lesson_resource_completions`, `quiz_attempts`, `quiz_attempt_topic_scores`, and `quiz_attempt_question_results` plus immutability `BEFORE UPDATE` triggers.
   - `0005` tightens `BEFORE UPDATE` pointer nullification strictly to missing parent rows (`NOT EXISTS` in `topics`/`questions`) and adds `BEFORE DELETE` protection (`trg_quiz_attempts_no_arbitrary_delete`, `trg_quiz_attempt_topic_scores_no_arbitrary_delete`, `trg_quiz_attempt_question_results_no_arbitrary_delete`) blocking direct attempt/snapshot deletes while preserving intentional `subjects(id)` / parent-child cascades.
2. **Repository & Mapper Layers:**
   - `learnx-api/src/modules/progress/progress.repository.js` & `progress.mapper.js`: parameterized SQL queries, batched `loadResourceCompletions` (`ANY($1::uuid[])`), `upsertAndLockForTopic` (`FOR UPDATE`), and UUID-filtered counts.
   - `learnx-api/src/modules/quizzes/quizAttempt.repository.js` & `quizAttempt.mapper.js`: append-only `createAttempt`, batched `loadAttemptChildren`, SQL metrics aggregations (`aggregateStudentMetrics`, `aggregateCountsByStudent`, `aggregateBySubject`, `aggregateByTopic`), and `toQuizAttemptResponse()` emitting `question` & `options` snapshots.
   - `learnx-api/src/modules/quizzes/quizAttempt.constants.js`: decoupled `QUIZ_TYPES` from Mongoose for runtime PostgreSQL services.
   - `learnx-api/src/modules/enrollments/enrollment.repository.js`: added `lockByIdForUpdate()` for deterministic parent-to-child lock ordering.
3. **Service Layer Cutover (Zero Runtime Mongo Progress/Quiz Dependencies):**
   - `progress.service.js`, `quizAttempt.service.js`, `subject.service.js`, `topic.service.js`, `enrollment.service.js`, `analytics.service.js`, and `admin.service.js` execute entirely against PostgreSQL repositories inside `withPgTransaction` (where multi-write atomicity applies).
   - Both `LessonProgress` and `QuizAttempt` Mongoose model imports were removed from all runtime application modules while keeping model files and Mongo collections untouched for migration compatibility.
4. **GraphQL & Frontend Snapshot Support:**
   - `QuizQuestionResult` in `graphql.schema.js` and `STUDENT_WORKSPACE_QUERY` in `graphqlService.js` add nullable `question` and `options` fields.
   - Student (`QuizAttemptDetailsPage.jsx`) and Admin (`StudentAttemptDetailsPage.jsx`) attempt review pages prioritize stored snapshots over live questions and render explicit unavailable-content fallbacks for legacy detached records.
5. **Compatibility & Untouched Boundaries:**
   - MongoDB connectivity (`connectDatabase()`), `/api/health`, `/api/health/ready`, authentication cookies/tokens, and `users.legacy_mongo_id` remain intact.
