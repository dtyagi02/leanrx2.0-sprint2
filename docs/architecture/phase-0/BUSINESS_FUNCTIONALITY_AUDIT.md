# LearnX — Business Functionality Audit (Phase 0)

---

## 1. Feature Classification Matrix

| # | Domain / Feature | Status | Evidence & Notes |
| :- | :--- | :--- | :--- |
| 1 | **Authentication & User Management** | **Implemented and tested** *(minor gaps)* | Register (`STUDENT` only, duplicate rejection `409`), login (`bcryptjs`, `blocked` `403`, `learnx_token` HttpOnly cookie), `/me` live `tokenVersion` check, logout revocation, CSRF `verifyAllowedOrigin`, rate limiter (`429`). Gap: `POST /api/auth/register` rate-limit 429 & malformed/expired JWT edge cases untested; password reset / profile editing **Not implemented**. |
| 2 | **Roles & Permissions (`STUDENT` / `ADMIN`)** | **Implemented and tested** | `requireRole` separates `STUDENT` and `ADMIN` routes; `ADMIN` blocked from `POST /api/graphql` (`studentWorkspace`), `POST /api/enrollments`, `/api/progress/*`, `/api/quiz-attempts`; `STUDENT` blocked from `/api/admin/*` and curriculum writes. |
| 3 | **Course & Subject Management** | **Implemented and tested** | Public catalog (`GET /api/subjects` with `q`/`search`, `difficulty`, `page`/`limit`), `GET /api/subjects/:id`, Admin CRUD, transactional `DELETE /api/subjects/:id` cascade. Gap: `PUT` 409 duplicate name conflict & `?search=` param alias untested; Host `SubjectExplorerSection` silently falls back to hardcoded mock `FALLBACK_SUBJECTS` on failure (`topicsCount` hardcoded `|| 6`). |
| 4 | **Topics & Learning Resources** | **Implemented and tested** *(UI delete UX gap)* | Ordered Topics per Subject, Resources (`Article`, `Video`, `Documentation`, `PDF`, `External Link`), URL validation, case-insensitive unique names/titles, enrollment-gated reads, transactional `DELETE /api/topics/:id` preserving QuizAttempt snapshots. Gap: Admin `QuestionsPage`, `ResourcesPage`, and `SubjectDetailPage` delete without confirmation dialog (`QuestionsPage`/`ResourcesPage` also lack `try/catch` around `remove`). |
| 5 | **Student Enrollment** | **Implemented and tested** | `POST /api/enrollments` (`409` duplicate prevention at API + MongoDB unique index `(studentId, subjectId)`), `GET /api/enrollments/me`, `GET /api/enrollments/check/:subjectId`, `requireEnrollmentFor` gating Topics/Questions/Resources/Progress. Self-unenrollment is **Not implemented** (intentional per `TESTING.md:58`). |
| 6 | **Topic Completion** | **Implemented and tested** | `POST /api/progress/resources/:id/complete` (idempotent, `ENROLLED -> IN_PROGRESS`), `POST /api/progress/topics/:id/complete` (requires all valid topic resources completed AND if topic has questions, quiz score $\ge 60\%$), plus auto-completion inside `recordTopicQuizOutcome`. |
| 7 | **Course Progress** | **Implemented and tested** | `recalculateEnrollmentStatus` derives `ENROLLED` / `IN_PROGRESS` / `COMPLETED`, `completedTopicsCount`, `totalTopicsCount`, and `progressPercent` atomically; zero-topic subjects never transition to `COMPLETED`. |
| 8 | **Quizzes & Assessments** | **Implemented and tested** | Topic Quizzes and Subject Quizzes; `StudentQuestion` GraphQL schema and REST `GET /api/questions` strictly omit `correctAnswer` and `explanation` for `STUDENT`; client timer auto-submits cleanly. Gap: `Question.options` length is fixed at 4; no timed server-side quiz expiry enforcement (timer is client-only). |
| 9 | **Quiz Attempts & Grading** | **Implemented and tested** | Server-authoritative grading in `submitQuizAttempt` inside ACID transaction; rejects duplicates, cross-subject/cross-topic items, invalid `selectedAnswer`; returns `correctAnswer`, `correct`, `explanation` only post-submission; updates `LessonProgress` (`bestQuizScore`, `lastQuizScore`, `quizPassed`) and `Enrollment`. |
| 10 | **Student Dashboard & Learning Path** | **Implemented and tested** *(architectural duplication)* | Dashboard, Progress, Quiz History, Quiz Attempt Details, and Adaptive Learning Path (`analyseProgress` + backend `computeStudentAnalytics`). Discrepancy: `DashboardPage`/`ProgressPage` merge backend `analytics` with client `report`, while `SimpleLearningPathPage` relies on client `report.topics` and recomputes focus/progress locally. |
| 11 | **Admin Dashboard & Management** | **Implemented but insufficiently tested** | `OverviewPage`, `SubjectsPage`, `SubjectDetailPage`, `StudentsPage`, `StudentDetailPage`, `StudentAttemptDetailsPage`, `ReportsPage` work against live API, plus block/unblock revocation. Gaps: `OverviewPage`, `SubjectsPage`, `QuestionsPage`, `ResourcesPage`, `LoginPage`, `StudentAttemptDetailsPage`, and `SettingsPage` (empty placeholder) have no Vitest unit tests; `listStudentsForAdmin` hardcodes `subjects: []`, `latestScore: null`; `StudentAttemptDetailsPage` imports `QuizAnswerReview` across MFE boundary. |
| 12 | **Community / Social Features (Posts, Comments, Likes, Follows, Audit Logs)** | **Not implemented** | Zero backend models/endpoints or frontend UI exist for posts, comments, likes, follows, or admin audit logs. |

---

## 2. Critical Business Rules That Must Remain Unchanged During Migration

1. **Identity & Session Revocation**:
   * Public registration (`/api/auth/register`) always creates `STUDENT` accounts and normalizes usernames (`trim().toLowerCase()`).
   * Passwords are hashed with `bcryptjs` (cost `10`); existing `$2a$`/`$2b$` hashes must remain valid across DB cutover.
   * Every authenticated request checks live user `tokenVersion` and `blocked` status; blocking a user increments `tokenVersion` and immediately returns `403 'access denied from the admin'`.
2. **Enrollment & Content Access Control**:
   * Subjects are publicly browsable, while Topics, Questions, Resources, and Progress require an active `Enrollment` for `STUDENT` users (`ADMIN` bypasses).
   * Duplicate `(studentId, subjectId)` enrollments must fail with `409 Conflict`.
3. **Completion & Progress Rules** (`src/config/learningRules.js`):
   * `MASTERY_THRESHOLDS = { strong: 80, developing: 60 }`, `REVIEW_DUE_DAYS = 14`, `PASSING_TOPIC_SCORE = 60`.
   * Completing a resource does **not** complete its topic; it only moves `Enrollment` from `ENROLLED` to `IN_PROGRESS`.
   * Completing a topic requires 100% of its resources completed AND (when `questionCount > 0`) a passing topic quiz score $\ge 60\%$.
   * `Enrollment` transitions to `COMPLETED` only when `totalTopicsCount > 0` and `completedTopicsCount === totalTopicsCount`.
4. **Quiz Grading & Answer Key Protection**:
   * `correctAnswer` and `explanation` must **never** be exposed to `STUDENT` queries (REST or GraphQL) prior to grading.
   * Grading is strictly server-side (`Math.round((correctCount * 100) / total)`) inside an atomic transaction updating `QuizAttempt`, `LessonProgress`, and `Enrollment`.
   * Unanswered items use `selectedAnswer = -1` (or `null` normalized to `-1`).
5. **Cascade vs. Snapshot Semantics**:
   * Deleting a `Subject` cascades to all child records including `QuizAttempt`s.
   * Deleting a `Topic` deletes child `Question`, `Resource`, and `LessonProgress` records and recalculates `Enrollment`, while **preserving** historical `QuizAttempt`s as immutable snapshots (excluded from active topic analytics).
6. **Admin Metrics Semantics**:
   * `activeStudents` strictly counts distinct students who have at least one `QuizAttempt` (not merely registered or enrolled).
   * Topic weakness (`needsAttentionCount`) counts topic-score entries `< 60%`.
