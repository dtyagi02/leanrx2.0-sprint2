# Phase 3 — Cross-Database Compatibility (PostgreSQL + MongoDB)

## 1. Domain Ownership Split (Phase 3)

| Domain | Source of Truth | Key Identifier Strategy |
|---|---|---|
| `users` (Identity & Auth) | **PostgreSQL** | `users.id` (`UUID`) PK + `users.legacy_mongo_id` (`VARCHAR(24)`) |
| `subjects`, `topics`, `topic_prerequisites`, `questions`, `resources` | **PostgreSQL** | `UUID` PKs & FKs + deterministic `legacy_mongo_id` (`VARCHAR(24)`) |
| `enrollments` | **PostgreSQL** | `UUID` PK, `student_id -> users(id)`, `subject_id -> subjects(id)` + `legacy_mongo_id` |
| `lessonprogresses` | **MongoDB** (unmigrated) | Stores `ObjectId` references matching `legacy_mongo_id` values |
| `quizattempts` | **MongoDB** (unmigrated) | Stores immutable assessment snapshot with `ObjectId` IDs |

---

## 2. How Compatibility Works Without Dual Writes

- MongoDB `LessonProgress` and `QuizAttempt` documents retain native 24-hex `Schema.Types.ObjectId` fields (`studentId`, `enrollmentId`, `subjectId`, `topicId`, `completedResourceIds[]`, `questionResults[].questionId`, `topicScores[].topicId`).
- Migrated PostgreSQL entities store their canonical `UUID` primary key (`id`) and `UUID` foreign keys internally, while retaining `legacy_mongo_id`:
  - **Migrated rows**: preserve original MongoDB `_id` verbatim.
  - **New post-cutover rows**: generate a transitional 24-hex ObjectId (`allocateTransitionalMongoId()`) persisted **only** in PostgreSQL (zero MongoDB writes).
- Services and resolvers (`progress.service.js`, `quizAttempt.service.js`, `analytics.service.js`, `admin.service.js`, `enrollmentMiddleware.js`) read Curriculum & Enrollment state strictly from PostgreSQL repositories and pass external 24-hex compatibility IDs when querying or saving MongoDB `LessonProgress` and `QuizAttempt`.
- Database-specific validators remain strictly separated (`assertUuid` for PostgreSQL `findById` / `updateById` / `deleteById` vs `assertObjectId` for `findByLegacyMongoId` / MongoDB schemas).

---

## 3. Historical QuizAttempt Snapshots & Cross-DB Consistency

- **Immutable Quiz Snapshots**: Updating or deleting a `Question` or `Topic` in PostgreSQL (`topic.service.js` `deleteTopicCascade`, `question.service.js`) does **not** delete or mutate historical `QuizAttempt` documents in MongoDB. Student quiz history (`/api/quiz-attempts`) preserves `questionResults` (`correctAnswer`, `selectedAnswer`, `explanation`) verbatim, while active analytics & topic reports evaluate only active PostgreSQL `Topics`.
- **Subject Deletion Cascade**: `deleteSubjectCascade` runs PostgreSQL `withPgTransaction` (`ON DELETE CASCADE` removes `topics`, `topic_prerequisites`, `questions`, `resources`, `enrollments` atomically), and cleans up unmigrated MongoDB `LessonProgress` and `QuizAttempt` docs once the PostgreSQL transaction commits.
- **Progress & Quiz Transactions**: `completeResource`, `completeTopic`, and `submitQuizAttempt` run inside MongoDB `withTransaction` (`{ required: true }`); PostgreSQL `enrollmentRepository.updateStatusById` runs inside that transaction block so any PostgreSQL update error automatically aborts and rolls back MongoDB `LessonProgress` / `QuizAttempt` changes without distributed 2PC.
