# Phase 3 — GraphQL `studentWorkspace` Mixed-Source Integration

## 1. Updated Data Sources

`POST /api/graphql` remains read-only and restricted to authenticated `STUDENT` accounts via `requireAuth`, `requireRole(ROLES.STUDENT)`, depth/complexity/alias limits, and CSRF origin checks.

| Field (`StudentWorkspace`) | Resolver Service | Backing Store After Phase 3 |
|---|---|---|
| `subjects` | `listSubjects()` | **PostgreSQL** (`subjects`) |
| `enrollments` | `listStudentEnrollments()` | **PostgreSQL** (`enrollments`, `subjects`, `topics`) + **MongoDB** (`LessonProgress`) |
| `topics` | `listTopics({ enrolledSubjectIds })` | **PostgreSQL** (`topics` + `subjects`) |
| `questions` | `listQuestions({ enrolledSubjectIds }, ROLES.STUDENT)` | **PostgreSQL** (`questions`) — SQL projection omits `correct_answer` & `explanation` |
| `resources` | `listResources({ enrolledSubjectIds })` | **PostgreSQL** (`resources` joined to `topics`) |
| `progress` | `getAllStudentProgress()` | **PostgreSQL** (`enrollments`, `subjects`, `topics`, `resources`, `questions`) + **MongoDB** (`LessonProgress`) |
| `attempts` | `queryQuizAttempts({ studentId })` | **MongoDB** (`QuizAttempt`) |
| `analytics` | `computeStudentAnalytics()` | **PostgreSQL** (`users`, `enrollments`, `subjects`, `topics`, `resources`) + **MongoDB** (`QuizAttempt`, `LessonProgress`) |

---

## 2. Performance & Security Properties

- **Per-Request Loader Deduplication**: `createRequestLoaders(req.user?.id)` in [`graphql.routes.js`](../../../learnx-api/src/modules/graphql/graphql.routes.js) caches `getEnrolledSubjectIds(userId)` once per HTTP request so `topics`, `questions`, and `resources` resolvers issue only **1** `getEnrolledSubjectsForStudent` SQL query instead of 3.
- **Zero N+1 SQL Joins**: `resourceRepository.list({ enrolledSubjectIds })` joins `topics` directly in PostgreSQL (`WHERE t.subject_id = ANY($1::uuid[])`); `questionRepository.countGroupedByTopicIds` aggregates counts per topic in 1 `GROUP BY` query; selective field requests (`{ studentWorkspace { subjects { id } } }`) skip querying `topics`, `questions`, `resources`, `enrollments`, `progress`, or `attempts`.
- **Field Security**: `StudentQuestion` omits `correctAnswer` and `explanation` at the GraphQL schema layer, SQL `SELECT` layer, and `serializeQuestionForRole` mapper layer.
