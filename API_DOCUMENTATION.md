# LearnX REST API Documentation

Base URL: `http://localhost:8080/api`

All authenticated routes rely on the `learnx_token` HttpOnly cookie (or `Authorization: Bearer <token>`). Validation errors and failures use the standard `ApiError` JSON format:

```json
{
  "timestamp": "2026-12-02T09:00:00.000Z",
  "status": 400,
  "message": "Validation failed",
  "fieldErrors": { "fieldName": "Error message" }
}
```

---

## Health & Readiness

| Method | Endpoint | Auth / Role | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Public | Returns `{ status: "ok", service: "LearnX API", database: "connected" \| "disconnected" }` based on PostgreSQL readiness. |
| `GET` | `/health/ready` | Public | Verifies PostgreSQL connectivity and returns `200 { status: "ready", service: "LearnX API", databases: { postgres: "connected" } }` or `503 { status: "not_ready", service: "LearnX API", databases: { postgres: "unavailable" } }`. |

---

## Authentication (`/api/auth`)

| Method | Endpoint | Auth / Role | Request Body | Responses |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/auth/register` | Public | `{ name, username, password }` | `201` `{ id, username, name, role: "STUDENT" }`; `409` duplicate username; `400` invalid input |
| `POST` | `/auth/login` | Public | `{ username, password }` | `200` sets `learnx_token` cookie + `{ id, username, name, role }`; `401` invalid credentials; `403` blocked (`"access denied from the admin"`) |
| `GET` | `/auth/me` | Authenticated | `—` | `200` `{ id, username, name, role }`; `401` unauthenticated/invalid session; `403` blocked |
| `POST` | `/auth/logout` | Public / Cookie | `—` | `204` increments `tokenVersion` for valid tokens and clears `learnx_token` |

---

## Subjects (`/api/subjects`)

| Method | Endpoint | Auth / Role | Details |
| :--- | :--- | :--- | :--- |
| `GET` | `/subjects` | Public | Supports `?q=&search=&difficulty=&page=&limit=`. Excludes archived (`is_archived = TRUE`) subjects. Returns array when unpaginated, or `{ items, pagination }` when `page`/`limit` specified. |
| `GET` | `/subjects/:id` | Public | Returns Subject by 24-hex ID (`400` invalid ID, `404` missing). Includes `isArchived` and `archivedAt`. |
| `POST` | `/subjects` | `ADMIN` | Body: `{ name, description?, image?, difficulty? }` -> `201`. |
| `PUT` | `/subjects/:id` | `ADMIN` | Updates Subject fields -> `200`. |
| `DELETE` | `/subjects/:id` | `ADMIN` | Transactionally cascades Subject, Topics, Questions, Resources, Enrollments, LessonProgress, QuizAttempts when zero `discussion_posts` reference it -> `204`; otherwise returns `409 Conflict` directing Admin to archive instead (`ON DELETE RESTRICT`). |

---

## Topics (`/api/topics`)

| Method | Endpoint | Auth / Role | Details |
| :--- | :--- | :--- | :--- |
| `GET` | `/topics` | Authenticated | Optional `?subjectId=`. For `STUDENT`: `?subjectId=` requires active enrollment (`403` if unenrolled); unfiltered returns topics across enrolled subjects only. |
| `GET` | `/topics/:id` | Authenticated | Requires enrollment in parent subject for `STUDENT` (`403` if unenrolled). |
| `POST` | `/topics` | `ADMIN` | Body: `{ subjectId, name, description?, order?, difficulty?, estimatedMinutes?, prerequisites? }` -> `201`. |
| `PUT` | `/topics/:id` | `ADMIN` | Updates Topic -> `200`. |
| `DELETE` | `/topics/:id` | `ADMIN` | Transactionally deletes Topic, Questions, Resources, LessonProgress, recalculates Enrollments, preserves QuizAttempt snapshots -> `204`. |

---

## Questions (`/api/questions`)

- **Role Projection**: `ADMIN` responses include `correctAnswer` and `explanation`. `STUDENT` responses strictly **omit** `correctAnswer` and `explanation`.

| Method | Endpoint | Auth / Role | Details |
| :--- | :--- | :--- | :--- |
| `GET` | `/questions` | Authenticated | Optional `?topicId=`. Scoped to enrolled subjects for `STUDENT` (`403` if unenrolled for filtered topic). |
| `GET` | `/questions/:id` | Authenticated | Requires enrollment for `STUDENT`. |
| `POST` | `/questions` | `ADMIN` | Body: `{ subjectId, topicId, question, options[4], correctAnswer (0..3), explanation?, difficulty? }` -> `201`. |
| `PUT` | `/questions/:id` | `ADMIN` | Updates Question -> `200`. |
| `DELETE` | `/questions/:id` | `ADMIN` | Deletes Question -> `204`. |

---

## Resources (`/api/resources`)

| Method | Endpoint | Auth / Role | Details |
| :--- | :--- | :--- | :--- |
| `GET` | `/resources` | Authenticated | Optional `?topicId=`. Scoped to enrolled subjects for `STUDENT`. |
| `GET` | `/resources/:id` | Authenticated | Requires enrollment for `STUDENT`. |
| `POST` | `/resources` | `ADMIN` | Body: `{ topicId, title, description?, type?, url, estimatedMinutes? }` -> `201`. |
| `PUT` | `/resources/:id` | `ADMIN` | Updates Resource -> `200`. |
| `DELETE` | `/resources/:id` | `ADMIN` | Deletes Resource -> `204`. |

---

## Enrollments (`/api/enrollments` & `/api/admin/subjects/:subjectId/enrollments`)

| Method | Endpoint | Auth / Role | Details |
| :--- | :--- | :--- | :--- |
| `POST` | `/enrollments` | `STUDENT` | Body: `{ subjectId }`. Returns `201` enriched enrollment; `409` if already enrolled or if target Subject is archived. |
| `GET` | `/enrollments/me` | `STUDENT` | Returns enrolled subjects with `totalTopicsCount`, `completedTopicsCount`, `progressPercent`, and `status`. |
| `GET` | `/enrollments/check/:subjectId` | `STUDENT` | Returns `{ enrolled: boolean, enrollment }`. |
| `GET` | `/enrollments/:id` | `STUDENT` | Owner-only (`403` if another student's enrollment). |
| `GET` | `/admin/subjects/:subjectId/enrollments` | `ADMIN` | Lists students enrolled in a subject (`passwordHash` omitted). |

---

## Learning Progress (`/api/progress`)

| Method | Endpoint | Auth / Role | Details |
| :--- | :--- | :--- | :--- |
| `GET` | `/progress` | `STUDENT` | Returns `{ enrollments, completedTopicIds, topics }` across enrolled subjects. |
| `GET` | `/progress/enrollments/:enrollmentId` | `STUDENT` | Owner-only enrollment progress breakdown. |
| `GET` | `/progress/subjects/:subjectId` | `STUDENT` | Enrollment-gated subject progress breakdown. |
| `POST` | `/progress/resources/:resourceId/complete` | `STUDENT` | Transactionally marks resource complete (idempotent), updates `lastAccessedAt`, transitions `ENROLLED -> IN_PROGRESS`. Returns `{ topicProgress, subjectProgress, enrollment }`. |
| `POST` | `/progress/topics/:topicId/complete` | `STUDENT` | Transactionally marks topic complete only when all topic resources are complete and (if questions exist) topic quiz score `>= 60%`. |

---

## Quiz Attempts (`/api/quiz-attempts`)

| Method | Endpoint | Auth / Role | Details |
| :--- | :--- | :--- | :--- |
| `POST` | `/quiz-attempts` | `STUDENT` | Body: `{ subjectId, topicId (24-hex ID for TOPIC, null for SUBJECT), quizType ("TOPIC"\|"SUBJECT"), questionResults: [{ questionId, subjectId?, topicId?, selectedAnswer }] }`. Rejects empty/duplicate/cross-topic/cross-subject items. Returns `201` server-graded attempt with `score`, `topicScores`, and `questionResults` including `question`, `options`, `correctAnswer`, `correct`, `explanation`. |
| `GET` | `/quiz-attempts` | `STUDENT` | Supports `?subjectId=&topicId=&page=&limit=`. Scoped to authenticated student. |
| `GET` | `/quiz-attempts/:attemptId` | `STUDENT` | Owner-only attempt details with review feedback. |

---

## Student Analytics (`/api/analytics`)

| Method | Endpoint | Auth / Role | Details |
| :--- | :--- | :--- | :--- |
| `GET` | `/analytics/me` | `STUDENT` | Returns `{ studentSummary, enrollmentStats, quizStats, mastery }` (`strongTopics`, `developingTopics`, `weakTopics`, `notStartedTopics`, `reviewDueTopics`, `topics`, `recommendations`, `recommendedTopic`). |

---

## Admin Oversight & Reports (`/api/admin`)

All `/api/admin/*` endpoints require `ADMIN` role (`403` for students).

| Method | Endpoint | Details |
| :--- | :--- | :--- |
| `GET` | `/admin/students` | Lists registered students with attempt counts and average quiz accuracy. |
| `GET` | `/admin/students/metrics` | Returns `{ activeStudents, averageAccuracy }`. |
| `GET` | `/admin/students/:id` | Returns `StudentSummary` + `enrollments`, `progress`, `enrollmentStats`, `quizStats`, `mastery`. |
| `GET` | `/admin/students/:id/enrollments` | Lists enrollments for the student. |
| `GET` | `/admin/students/:id/progress` | Returns learning progress summary for the student. |
| `GET` | `/admin/students/:id/quiz-attempts` | Lists student's quiz history (`?subjectId=&topicId=&page=&limit=`). |
| `GET` | `/admin/students/:id/quiz-attempts/:attemptId` | Returns full graded quiz attempt details. |
| `PATCH` | `/admin/students/:id/block` | Blocks student (`blocked: true`) and increments `tokenVersion` for immediate session revocation. |
| `PATCH` | `/admin/students/:id/unblock` | Restores student access (`blocked: false`). |
| `GET` | `/admin/quiz-attempts` | Lists quiz attempts platform-wide with optional filters. |
| `GET` | `/admin/quiz-attempts/:attemptId` | Returns single quiz attempt details. |
| `GET` | `/admin/reports` | Returns `{ summary, subjects, topics }` with enrollment counts, completed courses, quiz averages, and topic `< 60%` weakness counts. |
| `GET` | `/admin/subjects` | Lists all subjects including archived (`isArchived: true`) for Admin management. |
| `PATCH` | `/admin/subjects/:subjectId/archive` | Body: `{ archived: boolean }`. Sets `is_archived` and `archived_at` (`NOW()` or `NULL`) while preserving enrollments, progress, and discussions. |

---

## Selective GraphQL Endpoint (`POST /api/graphql`)

LearnX exposes a single read-only GraphQL endpoint for consolidated student workspace loading (`fetchStudentWorkspace` in Redux), coexisting with the REST API above.

### REST vs GraphQL Responsibility Split

| Interface | Operations |
| :--- | :--- |
| **GraphQL (`POST /api/graphql`)** | Read-only `studentWorkspace` query combining `subjects`, `enrollments`, `topics`, `questions`, `resources`, `progress`, `attempts`, and `analytics` in one request (field-selectable). |
| **REST (`/api/*`)** | Auth (`/auth/*`), public catalog search/pagination (`/subjects`), curriculum CRUD (`/subjects`, `/topics`, `/questions`, `/resources`), enrollments (`POST /enrollments`), resource/topic completion (`POST /progress/*`), quiz submission & history (`/quiz-attempts`), analytics fallback (`/analytics/me`), and all Admin operations (`/admin/*`). |

### Authentication, Authorization & Hardening
- **Authentication**: Reuses `requireAuth` (`learnx_token` HttpOnly cookie or `Authorization: Bearer <token>`), live PostgreSQL `tokenVersion` checks, and immediate rejection of `blocked: true` accounts (`403 "access denied from the admin"`).
- **Role Restriction**: `studentWorkspace` is restricted to `STUDENT` users (`ADMIN` requests return `403 Insufficient permissions`).
- **Identity Isolation**: Takes no `studentId` argument; always scopes private data (`enrollments`, `progress`, `attempts`, `analytics`) to `context.user.id`.
- **Enrollment Scoping**: `topics`, `questions`, `resources`, and `progress` only return content belonging to the student's enrolled subjects.
- **Question Security**: `StudentQuestion` schema omits `correctAnswer` and `explanation`; querying them fails validation (`400 GRAPHQL_VALIDATION_FAILED`).
- **CSRF & Abuse Protections**: Inherits `helmet`, `cors`, `sanitizeRequest`, and `verifyAllowedOrigin` on `POST /api/graphql`, enforces read-only operations (mutations rejected with `400`), maximum query depth (`7`), maximum complexity (`1000`), and alias limit (`40`).

### Example Query & Available Fields

```graphql
query StudentWorkspace {
  studentWorkspace {
    subjects { id name description image difficulty }
    enrollments {
      id studentId subjectId status enrolledAt completedAt
      totalTopicsCount completedTopicsCount progressPercent
      subject { id name description image difficulty }
    }
    topics { id subjectId name description order difficulty estimatedMinutes prerequisites }
    questions { id subjectId topicId question options difficulty }
    resources { id topicId title description type url estimatedMinutes }
    progress {
      topicId subjectId enrollmentId name order completed completedAt lastAccessedAt
      completedResourceIds completedResourcesCount totalResourcesCount allResourcesCompleted
      questionCount bestQuizScore lastQuizScore quizPassed canComplete
    }
    attempts {
      id studentId subjectId topicId quizType score percentage total correctCount incorrectCount date
      topicScores { topicId correct total score }
      questionResults { questionId subjectId topicId selectedAnswer correctAnswer correct explanation }
    }
    analytics {
      studentSummary { id name username role subjects attempts accuracy latestScore blocked }
      enrollmentStats { totalSubjectsEnrolled completedSubjects inProgressSubjects overallLearningProgress completedTopicsCount totalTopicsCount }
      quizStats { totalQuizzesAttempted averageQuizScore bestQuizPerformance latestScore }
      mastery {
        strongTopics { id subjectId name score level }
        developingTopics { id subjectId name score level }
        weakTopics { id subjectId name score level }
        notStartedTopics { id subjectId name score level }
        reviewDueTopics { id subjectId name score level isReviewDue reviewDueAt }
        topics { id subjectId name score level }
        recommendations { topicId subjectId name level priorityScore isReviewDue reviewDueAt reasons }
        recommendedTopic { id subjectId name score level priorityScore isReviewDue reviewDueAt reasons }
      }
    }
  }
}
```

---

## Social Profiles & Follows (`/api/social/profiles/*` & `/api/social/follows/*`)

All `/api/social/*` endpoints require an authenticated, non-blocked `STUDENT` session (`ADMIN` requests return `403`, blocked students return `403` and revoke `learnx_token`). Rate-limited social write operations (`PATCH /social/profiles/me`, `POST/DELETE /social/follows/:studentId`) return `429` when exceeded.

| Method | Endpoint | Auth / Role | Details |
| :--- | :--- | :--- | :--- |
| `GET` | `/social/profiles/me` | `STUDENT` | Returns authenticated student's public profile (`id, username, name, bio, role, followersCount, followingCount, postsCount, isOwnProfile, isFollowing, createdAt`). |
| `PATCH` | `/social/profiles/me` | `STUDENT` | Strict Zod body: `{ name? (1..100), bio? (0..300) }` (at least one field; unknown fields such as `username` rejected with `400`). Returns updated profile. |
| `GET` | `/social/profiles/search` | `STUDENT` | Query: `?q=&limit=15&cursor=` (`limit` `1..30`). Case-insensitive search on active `STUDENT` `username`/`name`, excluding `ADMIN` and blocked users. Keyset `{ sortKey, id }` pagination returning `{ items, nextCursor, hasNextPage }`. |
| `GET` | `/social/profiles/:studentId` | `STUDENT` | Returns active `STUDENT` public profile by 24-hex ID (`400` malformed ID, `404` missing, blocked, or `ADMIN` user). |
| `POST` | `/social/follows/:studentId` | `STUDENT` | Idempotently creates follow relationship (`ON CONFLICT DO NOTHING`) inside `withPgTransaction()`. Rejects self-follow (`400`) and non-active/ADMIN targets (`404`). Returns `{ followingStudentId, following: true, followersCount, followingCount }`. |
| `DELETE` | `/social/follows/:studentId` | `STUDENT` | Idempotently removes follow relationship inside `withPgTransaction()`. Returns `{ followingStudentId, following: false, followersCount, followingCount }`. |
| `GET` | `/social/follows/:studentId/followers` | `STUDENT` | Query: `?limit=20&cursor=` (`limit` `1..50`). Returns active student followers ordered by `(created_at DESC, follower_id DESC)` with `{ createdAt, id }` keyset cursor. |
| `GET` | `/social/follows/:studentId/following` | `STUDENT` | Query: `?limit=20&cursor=` (`limit` `1..50`). Returns active followed students ordered by `(created_at DESC, following_id DESC)` with `{ createdAt, id }` keyset cursor. |

---

## Social Posts & Subject Discussions (`/api/social/posts/*`)

All `/api/social/posts*` routes require an authenticated, non-blocked `STUDENT` session (`ADMIN` accounts receive `403`).

| Method | Endpoint | Auth / Role | Details |
| :--- | :--- | :--- | :--- |
| `POST` | `/social/posts` | `STUDENT` | Rate-limited. Strict body: `{ scope: "GENERAL"\|"SUBJECT", subjectId?, title (1..180), body (1..4000) }`. `GENERAL` forbids `subjectId`; `SUBJECT` requires valid `subjectId` (`404` missing, `403` unenrolled, `409` archived). |
| `GET` | `/social/posts` | `STUDENT` | Query: `?feed=general\|subject&subjectId=&limit=20&cursor=` (`limit` `1..50`). Ordered `created_at DESC, id DESC` with `{ createdAt, id }` cursor. `subject` feed enforces eligible enrollment (`ENROLLED`, `IN_PROGRESS`, `COMPLETED`) and allows read-only access on archived subjects. |
| `GET` | `/social/posts/:postId` | `STUDENT` | UUID `postId`. Enforces `SUBJECT` enrollment (`403`) *before* active check (`404`). |
| `PATCH` | `/social/posts/:postId` | `STUDENT` | Rate-limited. Strict body: `{ title?, body? }`. Enforces enrollment (`403`), active (`404`), writable non-archived subject (`409`), and author ownership (`403`). |
| `DELETE` | `/social/posts/:postId` | `STUDENT` | Rate-limited. Soft-deletes post (`deleted_at = NOW()`, `deleted_by = req.user.pgId`). Same deterministic `403`/`404`/`409`/`403` checks. |
