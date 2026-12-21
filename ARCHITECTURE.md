# LearnX System Architecture

## 1. High-Level Topology

LearnX uses a modular monolith API (`learnx-api/`) combining REST endpoints with a selective read-only GraphQL endpoint (`POST /api/graphql`), paired with a Vite Module Federation frontend (`learnx-mfe/`).

```
Browser (localhost:5000)
 ├── Host Shell (apps/host)
 │    ├── Public Catalog & Course Detail (/ , /subjects, /subjects/:subjectId)
 │    ├── Remote: Admin MFE (http://localhost:5001/assets/remoteEntry.js -> /admin/*)
 │    └── Remote: Student MFE (http://localhost:5002/assets/remoteEntry.js -> /student/*)
 └── Shared Services & Design System (packages/shared)
      └── fetch(..., { credentials: 'include' }) -> http://localhost:8080/api/*
```

### Module Federation Configuration
- **Admin Remote** (`vite.admin.config.js`): exposes `./AdminApp` (`apps/admin/src/AdminApp.jsx`) as `remoteEntry.js` on port `5001`.
- **Student Remote** (`vite.student.config.js`): exposes `./StudentApp` (`apps/student/src/StudentApp.jsx`) as `remoteEntry.js` on port `5002`.
- **Host Shell** (`vite.host.config.js`): mounts on port `5000`, lazily loads remotes in production via `apps/host/src/remotes.jsx`, and shares `react`, `react-dom`, `react-router-dom`, and `lucide-react` via `vite.shared-federation.js`.

---

## 2. Frontend API & State Layer (`packages/shared`)

- [apiClient.js](file:///C:/Users/DevanshTyagi/OneDrive%20-%20Academian%20India%20Private%20Limited/Desktop/learnXassig2/learnx-mfe/packages/shared/src/services/apiClient.js): Central `fetch` client (`credentials: 'include'`), configurable `VITE_API_BASE_URL` (default `http://localhost:8080/api`), string ObjectId preservation, `fieldErrors` extraction, and `learnx:unauthorized` event dispatch on `401` or blocked-account `403`.
- Entity & LMS services: `authService.js`, `graphqlService.js` (`POST /api/graphql` student workspace consolidation), `subjectService.js`, `topicService.js`, `questionService.js`, `resourceService.js`, `enrollmentService.js`, `progressService.js`, `analyticsService.js`, `studentService.js`, `learningPathService.js`, `socialService.js` (`/api/social/profiles/*`, `/api/social/follows/*`, `/api/social/posts/*`).
- `apps/student/src/store/studentDataSlice.js`: Loads the student workspace (`subjects`, `enrollments`, `topics`, `questions`, `resources`, `progress`, `attempts`, `analytics`) in one `graphqlService.getStudentWorkspace()` request while keeping mutations (`enroll`, `completeResource`, `completeTopic`, `recordAttempt`) and `analyticsService` fallback on REST.
- `apps/student/src/store/socialSlice.js`: Manages community and subject discussion feeds (`feedsByKey`) and single-post detail state (`activePost`), clearing cleanly via `resetSocialData()` on logout or unauthenticated state.
- `useAuth.js`: Resolves current user via `GET /api/auth/me` on mount and clears local session state upon `learnx:unauthorized`.
- `RoleAccessDenied.jsx` & `NotFoundPage.jsx`: Explicit UI handling for role mismatches across `/admin/*` vs `/student/*` and unknown routes (`*`).

---

## 3. Authentication & Authorization Flow

### Authentication
1. `POST /api/auth/register` hashes passwords with `bcryptjs` (10 rounds) and always assigns `role: 'STUDENT'`.
2. `POST /api/auth/login` verifies password hash, rejects `blocked: true` accounts (`403 "access denied from the admin"`), and issues a signed JWT in an `HttpOnly`, `SameSite=Lax` cookie (`learnx_token`).
3. `requireAuth` (`src/middleware/authMiddleware.js`) verifies the JWT signature and queries PostgreSQL (`users` table) on every protected request, checking:
   - `user.tokenVersion === payload.tokenVersion` (revoked on block or logout).
   - `!user.blocked` (clears cookie and rejects active sessions with `403`).
4. `POST /api/auth/logout` verifies any present token, increments `user.token_version` in PostgreSQL to invalidate replayed tokens server-side, and clears `learnx_token`.

### Authorization Layers
- **Origin CSRF guard** (`verifyAllowedOrigin`): Rejects cookie-authenticated state-changing (`POST/PUT/PATCH/DELETE`) requests whose `Origin`/`Referer` is not in `CORS_ALLOWED_ORIGINS`.
- **Input sanitization** (`sanitizeRequest`): Recursively strips keys starting with `$` or containing `.` from `body`, `query`, and `params`.
- **RBAC** (`requireRole`): Separates `STUDENT` routes (including `POST /api/graphql` `studentWorkspace` and `/api/social/*` social endpoints) from `ADMIN` endpoints (`/api/admin/*`, curriculum `POST/PUT/DELETE`). `ADMIN` accounts and blocked students are forbidden (`403`) on `/api/social/*`, and inactive/`ADMIN` accounts are excluded from social profile lookups, student search, and follower/following lists.
- **GraphQL Security (`src/modules/graphql/`)**: Read-only `Query.studentWorkspace` (no `Mutation` type), `StudentQuestion` type excludes `correctAnswer`/`explanation`, per-request memoized enrollment scoping avoids N+1 enrollment lookups, and validation rules cap depth (`7`), complexity (`1000`), and aliases (`40`).
- **Enrollment Guard** (`requireEnrollmentFor` & `assertSubjectDiscussionAccess`): Ensures `STUDENT` users have an `Enrollment` record before accessing `/api/topics`, `/api/questions`, `/api/resources`, and `/api/progress` (admins bypass), while `assertSubjectDiscussionAccess` enforces `status IN ('ENROLLED', 'IN_PROGRESS', 'COMPLETED')` across all `SUBJECT` discussion feeds and posts (including read-only access on archived subjects and `409` write rejection when archived).
- **Object-Level Ownership**: Enrollments, progress reports, and quiz attempts verify `studentId === req.user.id`.

---

## 4. Database Schema & Relationships (`learnx-api`, PostgreSQL `0001`–`0007`)

All entities are stored in PostgreSQL with `UUID` primary keys internally and unique 24-character hex compatibility IDs (`legacy_mongo_id`) exposed over REST and GraphQL:

- **Users (`users`)**: `username` (case-insensitive unique index), `name`, `bio` (`VARCHAR(300) DEFAULT ''`, `chk_users_bio_length`, plus `idx_users_active_students_search_keyset` in `0006`), `password_hash`, `role` (`ADMIN` | `STUDENT`), `blocked`, `token_version`.
- **Social Follows (`student_follows`)**: Composite primary key `(follower_id, following_id)`, self-follow prevention constraint (`chk_student_follows_no_self_follow`), and descending cursor indexes (`idx_student_follows_follower_created`, `idx_student_follows_following_created`) added in `0006`.
- **Subjects (`subjects`)**: `name` (case-insensitive unique index), `description`, `difficulty` (`Beginner` | `Intermediate` | `Advanced`), `image`, plus archival columns (`is_archived`, `archived_at`, `chk_subjects_archive_consistency`, `idx_subjects_active_difficulty`) added in `0007`.
- **Discussion Posts (`discussion_posts`)**: `UUID` primary key, `author_id` (`ON DELETE SET NULL`), `scope` (`GENERAL` | `SUBJECT`), `subject_id` (`ON DELETE RESTRICT` preserving discussion history), `title`, `body`, soft-delete columns (`deleted_at`, `deleted_by`, `chk_posts_soft_delete_consistency`), partial feed indexes, and `trg_discussion_posts_set_updated_at` trigger added in `0007`.
- **Topics (`topics`, `topic_prerequisites`)**: belongs to `subjects` (`subject_id`), ordered by `display_order`, optional `difficulty`, `estimated_minutes`, plus normalized prerequisite foreign keys in `topic_prerequisites`.
- **Questions (`questions`)**: belongs to `subjects` & `topics` (`subject_id`, `topic_id`), 4 options, `correct_answer` (`0..3`), `explanation`, `difficulty`. Student endpoints omit `correctAnswer` and `explanation`.
- **Resources (`resources`)**: belongs to `topics` (`topic_id`), `title`, `type`, `url`, `estimated_minutes`, `description`.
- **Enrollments (`enrollments`)**: unique pair `(student_id, subject_id)`, `status` (`ENROLLED` | `IN_PROGRESS` | `COMPLETED`), `enrolled_at`, `completed_at`.
- **LessonProgress (`lesson_progress`, `lesson_resource_completions`)**: unique pair `(student_id, topic_id)` linked to `enrollment_id` and `subject_id`, tracks completed resources in `lesson_resource_completions`, `completed`, `completed_at`, `best_quiz_score`, `last_quiz_score`, `quiz_passed`, `last_quiz_at`.
- **QuizAttempts (`quiz_attempts`, `quiz_attempt_topic_scores`, `quiz_attempt_question_results`)**: belongs to `student_id` and `subject_id`, `quiz_type` (`SUBJECT` | `TOPIC`), nullable `topic_id`, server-computed `score`, `total`, normalized topic breakdown (`quiz_attempt_topic_scores`), and immutable historical question snapshots (`quiz_attempt_question_results`, protected by PostgreSQL triggers in `0004`–`0005`).

---

## 5. Core Workflows & Transaction Boundaries

1. **Cascading Deletes**:
   - `DELETE /api/subjects/:id` atomically deletes the Subject and cascades Topics, Questions, Resources, Enrollments, LessonProgress, and QuizAttempts inside `withPgTransaction()`.
   - `DELETE /api/topics/:id` atomically deletes child Questions, Resources, and LessonProgress, recalculates affected Enrollments, and preserves historical `QuizAttempt` records as immutable snapshots (`topic_id SET NULL`, retaining `original_topic_id` & snapshot fields).
2. **Resource & Topic Completion**:
   - `POST /api/progress/resources/:resourceId/complete` idempotently records resource completion inside `withPgTransaction()` (`FOR UPDATE` row locks on Enrollment -> LessonProgress) and transitions Enrollment from `ENROLLED` to `IN_PROGRESS` without marking the Topic complete.
   - `POST /api/progress/topics/:topicId/complete` requires all topic resources completed and (when the topic has questions) a passing topic quiz score (`>= 60%`).
   - Subject Enrollment transitions to `COMPLETED` only when `totalTopicsCount > 0` and all topics are completed.
3. **Server-Authoritative Quiz Grading**:
   - `QuizPage.jsx` submits only `{ subjectId, topicId, quizType, questionResults: [{ questionId, subjectId, topicId, selectedAnswer }] }`.
   - `quizAttempt.service.js` loads authoritative Question rows from PostgreSQL, rejects duplicates or cross-topic/cross-subject IDs, grades answers, persists immutable `QuizAttempt` snapshots, updates per-topic `LessonProgress`, and recalculates `Enrollment` status in one atomic `withPgTransaction()` transaction.
