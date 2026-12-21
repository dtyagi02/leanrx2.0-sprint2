# Phase 4 — Pre-Migration Audit (`LessonProgress` & `QuizAttempt`)

**Status:** Approved & Verified against repository source code  
**Phase Scope:** Migrate `LessonProgress` and `QuizAttempt` from MongoDB/Mongoose to PostgreSQL (`pg`) while preserving historical quiz snapshots, progress calculations, GraphQL `studentWorkspace` compatibility, REST contracts, analytics, admin views, and legacy MongoDB ObjectId compatibility.

---

## 1. Audited Source Collections & Schemas

### 1.1 `LessonProgress` ([`lessonProgress.model.js`](file:///learnx-api/src/modules/progress/lessonProgress.model.js))
- **MongoDB Collection:** `lessonprogresses`
- **Fields & Constraints:**
  - `studentId` (`ObjectId` ref `User`, required)
  - `enrollmentId` (`ObjectId` ref `Enrollment`, required)
  - `subjectId` (`ObjectId` ref `Subject`, required)
  - `topicId` (`ObjectId` ref `Topic`, required)
  - `completedResourceIds` (`[ObjectId]` ref `Resource`, default `[]`)
  - `completed` (`Boolean`, required, default `false`)
  - `completedAt` (`Date | null`, default `null`)
  - `lastAccessedAt` (`Date`, required, default `Date.now`)
  - `bestQuizScore` (`Number` 0–100 or `null`, default `null`)
  - `lastQuizScore` (`Number` 0–100 or `null`, default `null`)
  - `quizPassed` (`Boolean`, required, default `false`)
  - `lastQuizAt` (`Date | null`, default `null`)
  - `createdAt`, `updatedAt` (`TIMESTAMPTZ` equivalent timestamps)
- **Indexes:**
  - Unique `(studentId, topicId)`
  - Non-unique `(studentId, subjectId)` and `(enrollmentId, completed)`

### 1.2 `QuizAttempt` ([`quizAttempt.model.js`](file:///learnx-api/src/modules/quizzes/quizAttempt.model.js))
- **MongoDB Collection:** `quizattempts`
- **Fields & Constraints:**
  - `studentId` (`ObjectId` ref `User`, required)
  - `subjectId` (`ObjectId` ref `Subject`, required)
  - `topicId` (`ObjectId` ref `Topic | null`, default `null`)
  - `quizType` (`'SUBJECT' | 'TOPIC'`, required)
  - `score` (`Number` 0–100, required), `total` (`Number >= 1`), `correctCount` (`Number >= 0`), `incorrectCount` (`Number >= 0`)
  - `date` (`Date`, required, default `Date.now`), `createdAt`, `updatedAt`
  - Embedded `topicScores[]`: `{ topicId (ObjectId ref Topic, required), correct (>=0), total (>=1), score (0–100) }`
  - Embedded `questionResults[]`: `{ questionId (ObjectId ref Question, required), subjectId, topicId, selectedAnswer (-1..3), correctAnswer (0..3), correct (Boolean), explanation (String) }`
- **Historical Snapshot Gap Identified & Approved:**
  - The legacy Mongoose schema lacked `question` text and `options` array inside `questionResults[]`, causing student/admin attempt review pages (`QuizAttemptDetailsPage.jsx`, `StudentAttemptDetailsPage.jsx`) to look up live `questions[]` by `questionId`.
  - **Approved Phase 4 Decision:** Store nullable `question_text` and `options` (`TEXT[]`) on `quiz_attempt_question_results`, capture snapshots on all new quiz submissions, populate snapshots from live PostgreSQL `questions` during historical backfill when the question exists (leaving `null` without fabrication when already deleted), expose `question` and `options` on REST and GraphQL `questionResults[]`, and prefer snapshots over live questions in both frontend attempt-detail pages.

---

## 2. API Contracts & Consumers Audited

### 2.1 Progress REST Endpoints ([`progress.routes.js`](file:///learnx-api/src/modules/progress/progress.routes.js))
- `GET /api/progress` (`STUDENT`)
- `GET /api/progress/enrollments/:enrollmentId` (`STUDENT`)
- `GET /api/progress/subjects/:subjectId` (`STUDENT`)
- `POST /api/progress/resources/:resourceId/complete` (`STUDENT`)
- `POST /api/progress/topics/:topicId/complete` (`STUDENT`)

### 2.2 Quiz Attempt REST Endpoints ([`quizAttempt.routes.js`](file:///learnx-api/src/modules/quizzes/quizAttempt.routes.js) & `admin.routes.js`)
- `GET /api/quiz-attempts` (`STUDENT`)
- `GET /api/quiz-attempts/:attemptId` (`STUDENT`)
- `POST /api/quiz-attempts` (`STUDENT`)
- Admin routes: `GET /api/admin/students`, `GET /api/admin/students/metrics`, `GET /api/admin/students/:id`, `GET /api/admin/students/:id/enrollments`, `GET /api/admin/students/:id/progress`, `GET /api/admin/students/:id/quiz-attempts`, `GET /api/admin/students/:id/quiz-attempts/:attemptId`, `GET /api/admin/quiz-attempts`, `GET /api/admin/quiz-attempts/:attemptId`, `GET /api/admin/reports`

### 2.3 GraphQL Endpoint (`POST /api/graphql`)
- `studentWorkspace` returns `progress` (`StudentTopicProgress[]`), `attempts` (`QuizAttempt[]`), and `analytics` (`StudentAnalytics`).

---

## 3. Cross-Domain Dependencies & Approved Constraints

1. **Composite Referential Integrity:**
   - `lesson_progress` must bind `(enrollment_id, student_id, subject_id)` to `enrollments(id, student_id, subject_id)` and `(topic_id, subject_id)` to `topics(id, subject_id)`.
   - `lesson_resource_completions` must bind `(lesson_progress_id, topic_id)` and `(resource_id, topic_id)` to guarantee completed resources belong to the exact same topic as the progress record.
2. **Resource Deletion Semantics:**
   - Deleting a resource cascades (`ON DELETE CASCADE`) to `lesson_resource_completions`, preserving stale-resource cleanup semantics while leaving `lesson_progress` intact.
3. **Topic & Question Deletion vs. Subject Deletion:**
   - Deleting a `topic` or `question` must **preserve** historical `quiz_attempts` via column-scoped `ON DELETE SET NULL (topic_id)` / `ON DELETE SET NULL (question_id)` while preserving `original_topic_id`, `original_question_id`, `question_text`, `options`, answers, explanations, and scores.
   - Deleting an entire `subject` intentionally cascades (`ON DELETE CASCADE`) to remove associated `lesson_progress` and `quiz_attempts`, matching pre-migration cascade semantics.
4. **PostgreSQL Immutability & Concurrency:**
   - `BEFORE UPDATE` triggers prevent runtime updates to historical quiz snapshots while permitting FK `ON DELETE SET NULL` detachment.
   - `withPgTransaction` replaces MongoDB `withDatabaseTransaction` for migrated progress and quiz domains with canonical parent-to-child locking (`enrollments` -> sorted `lesson_progress` rows).
5. **Untouched Infrastructure:**
   - Existing MongoDB connectivity (`connectDatabase()`), `/api/health`, `/api/health/ready`, authentication cookies/tokens, and `users.legacy_mongo_id` remain intact.
