# Phase 5 — Pre-Migration Audit (MongoDB Retirement Assessment)

**Audit Mode:** Strictly Read-Only (no code, schema, data, test, or config changes applied)  
**Authoritative Target:** PostgreSQL (`pg`)

---

## 1. Executive Finding: Zero Unmigrated Business Domains Remain

Across Phases 1–4.1, **all eight business domains** previously stored in MongoDB have been migrated to PostgreSQL (`learnx` and `learnx_test` on migrations `0001` through `0005`), verified by automated test suites and direct read-only database inspection:

| # | MongoDB Collection | Mongoose Model File | Live Mongo Count (`learnx`) | Target PostgreSQL Table(s) | Live PG Count (`learnx`) | Runtime Source of Truth |
|---|---|---|---|---|---|---|
| 1 | `users` | `src/modules/auth/user.model.js` | 4 | `users` | 4 | PostgreSQL |
| 2 | `subjects` | `src/modules/subjects/subject.model.js` | 2 | `subjects` | 2 | PostgreSQL |
| 3 | `topics` | `src/modules/topics/topic.model.js` | 10 | `topics`, `topic_prerequisites` | 10 (+7 prereqs) | PostgreSQL |
| 4 | `questions` | `src/modules/questions/question.model.js` | 10 | `questions` | 10 | PostgreSQL |
| 5 | `resources` | `src/modules/resources/resource.model.js` | 9 | `resources` | 9 | PostgreSQL |
| 6 | `enrollments` | `src/modules/enrollments/enrollment.model.js` | 2 | `enrollments` | 2 | PostgreSQL |
| 7 | `lessonprogresses` | `src/modules/progress/lessonProgress.model.js` | 9 | `lesson_progress`, `lesson_resource_completions` | 9 (+5 completions) | PostgreSQL |
| 8 | `quizattempts` | `src/modules/quizzes/quizAttempt.model.js` | 3 | `quiz_attempts`, `quiz_attempt_topic_scores`, `quiz_attempt_question_results` | 3 (+10 topic scores, +11 results) | PostgreSQL |

No additional collections exist in the live `learnx` MongoDB database.

---

## 2. Schemas, Indexes & Constraints Inspected on Remaining MongoDB Models

1. **`User` (`users`, `user.model.js`):** `username` (unique, trimmed, lowercase, 3–30 chars), `name`, `passwordHash` (`select: false`), `role` (`STUDENT`/`ADMIN`), `blocked` (boolean), `tokenVersion` (number); indexes `_id_`, unique `username_1`, `role_1`.
2. **`Subject` (`subjects`, `subject.model.js`):** `name` (required, max 150), `description`, `image`, `difficulty` (`Beginner`/`Intermediate`/`Advanced`/`null`); indexes `_id_`, unique case-insensitive `name_1`, `difficulty_1`, text index `name_text_description_text`.
3. **`Topic` (`topics`, `topic.model.js`):** `subjectId` (`ObjectId` ref `Subject`), `name`, `description`, `order`, `difficulty`, `estimatedMinutes`, `prerequisites` (free text); indexes `_id_`, `subjectId_1_order_1`, unique case-insensitive `subjectId_1_name_1`.
4. **`Question` (`questions`, `question.model.js`):** `subjectId`, `topicId` (`ObjectId` refs), `question`, `options` (exact length 4 validator), `correctAnswer` (0–3), `explanation`, `difficulty`; indexes `_id_`, `topicId_1`, `subjectId_1_topicId_1`.
5. **`Resource` (`resources`, `resource.model.js`):** `topicId` (`ObjectId` ref), `title`, `description`, `type` (5-value enum/`null`), `url`, `estimatedMinutes`; indexes `_id_`, `topicId_1`, unique case-insensitive `topicId_1_title_1`.
6. **`Enrollment` (`enrollments`, `enrollment.model.js`):** `studentId`, `subjectId` (`ObjectId` refs), `status` (`ENROLLED`/`IN_PROGRESS`/`COMPLETED`), `enrolledAt`, `completedAt`; indexes `_id_`, unique `studentId_1_subjectId_1`, `studentId_1_status_1`, `subjectId_1_status_1`.
7. **`LessonProgress` (`lessonprogresses`, `lessonProgress.model.js`):** `studentId`, `enrollmentId`, `subjectId`, `topicId`, `completedResourceIds[]` (`ObjectId` refs), `completed`, `completedAt`, `lastAccessedAt`, `bestQuizScore`, `lastQuizScore`, `quizPassed`, `lastQuizAt`; indexes `_id_`, unique `studentId_1_topicId_1`, `studentId_1_subjectId_1`, `enrollmentId_1_completed_1`.
8. **`QuizAttempt` (`quizattempts`, `quizAttempt.model.js`):** `studentId`, `subjectId`, `topicId` (nullable), `quizType` (`SUBJECT`/`TOPIC`), `score`, `total`, `correctCount`, `incorrectCount`, `date`, plus embedded `topicScores[]` and `questionResults[]`; indexes `_id_`, 6 query/sort compound indexes.

---

## 3. Why MongoDB Still Remains Coupled Today

Although zero business endpoints query MongoDB collections, MongoDB cannot yet be turned off safely because:
1. `server.js` treats `connectDatabase(env.MONGO_URI)` as a fatal startup dependency.
2. `GET /api/health` and `GET /api/health/ready` report `mongoose.connection.readyState === 1` (`mongodb` status is required for HTTP 200 on `/api/health/ready`, and `GET /api/health`'s `database` field reflects MongoDB rather than PostgreSQL).
3. Active schemas and services import constant enums from `*.model.js` files (which execute `mongoose.model(...)` at module load).
4. Dead legacy auth files (`auth.routes.js`, `auth.controller.js`, `auth.service.js`) and `utils/transaction.js` still exist in `src/`.
5. External API/frontend JSON payloads and route params validate 24-hex ObjectId compatibility strings (`allocateTransitionalMongoId()` uses `new mongoose.Types.ObjectId().toHexString()`).
6. 15 of 19 backend Vitest files still initialize `connectDatabase` / `replicaSetHelper` / `dropDatabase()`.
