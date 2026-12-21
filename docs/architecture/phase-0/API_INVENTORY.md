# LearnX — REST & GraphQL API Inventory (Phase 0)

Base URL: `http://localhost:8080/api` (`learnx-api`). All authenticated calls accept `learnx_token` HttpOnly cookie or `Authorization: Bearer <token>`.

---

## 1. REST Endpoints Inventory

### Health (`/api/health`)
| Method | Endpoint | Auth | Role | Request | Response | Operation & Frontend Consumer |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | None | Public | — | `200 { status: 'ok', service: 'LearnX API', database: 'connected' \| 'disconnected' }` | DB readiness check. Consumed by `useApiStatus.js` in `Shell.jsx` every 15s. |

### Authentication (`/api/auth`)
| Method | Endpoint | Auth | Role | Request | Response | Operation & Frontend Consumer |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/register` | None | Public | Body: `{ name, username, password }` | `201 { id, username, name, role: 'STUDENT' }` / `409` / `400` | Registers `STUDENT` account (rate-limited). Consumed by `AuthPage.jsx` via `authService.register()`. |
| `POST` | `/api/auth/login` | None | Public | Body: `{ username, password }` | `200` + `Set-Cookie: learnx_token` + `{ id, username, name, role }` / `401` / `403` | Verifies password, rejects `blocked`, signs JWT (rate-limited). Consumed by `LoginPage.jsx` & `AuthPage.jsx` via `authService.login()`. |
| `GET` | `/api/auth/me` | Required | Any (`STUDENT` \| `ADMIN`) | — | `200 { id, username, name, role }` / `401` / `403` | Resolves live user & `tokenVersion`. Consumed by `useAuth.js` (`authService.currentUser()`). |
| `POST` | `/api/auth/logout` | Optional | Public / Cookie | Cookie or Bearer | `204` + clears cookie | Bumps `tokenVersion` if valid JWT present. Consumed by `useAuth.js` (`authService.logout()`). |

### Subjects (`/api/subjects`)
| Method | Endpoint | Auth | Role | Request | Response | Operation & Frontend Consumer |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/subjects` | None | Public | Query: `?q=&search=&difficulty=&page=&limit=` | `200 Subject[]` or `{ items, pagination }` + `X-Total-Count` | Lists/searches/paginates subjects. Consumed by Host (`StatsSection`, `SubjectExplorerSection`), Student (`SubjectsPage` search), Admin (`OverviewPage`, `SubjectsPage`, `StudentDetailPage`, `StudentAttemptDetailsPage`, `QuestionsPage`). |
| `GET` | `/api/subjects/:id` | None | Public | Param: `id` (ObjectId) | `200 Subject` / `400` / `404` | Single subject metadata. Consumed by Host `PublicSubjectPage`, Admin `SubjectDetailPage`. |
| `POST` | `/api/subjects` | Required | `ADMIN` | Body: `{ name, description?, image?, difficulty? }` | `201 Subject` / `409` | Creates subject. Consumed by Admin `SubjectsPage` (`subjectService.save`). |
| `PUT` | `/api/subjects/:id` | Required | `ADMIN` | Param `id`, Body: `{ name, description?, image?, difficulty? }` | `200 Subject` / `404` / `409` | Updates subject. Consumed by Admin `SubjectsPage` (`subjectService.save`). |
| `DELETE` | `/api/subjects/:id` | Required | `ADMIN` | Param: `id` | `204` / `404` / `503` | Transactional cascade delete of Subject + Topics + Questions + Resources + Progress + Enrollments + Attempts. Consumed by Admin `SubjectsPage` (`subjectService.remove`). |

### Topics (`/api/topics`)
| Method | Endpoint | Auth | Role | Request | Response | Operation & Frontend Consumer |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/topics` | Required | `ADMIN` or `STUDENT` | Query: `?subjectId=` | `200 Topic[]` (ordered) / `403` | `ADMIN`: all/by subject. `STUDENT`: `subjectId` requires enrollment (`403`), unfiltered scoped to enrolled subjects. Consumed by Admin (`OverviewPage`, `SubjectsPage`, `SubjectDetailPage`, `QuestionsPage`, `ResourcesPage`, `StudentDetailPage`, `StudentAttemptDetailsPage`). |
| `GET` | `/api/topics/:id` | Required | `ADMIN` or `STUDENT` | Param: `id` | `200 Topic` / `403` / `404` | Enrollment-gated topic lookup for students. Consumed by Student `TopicPage` access probe (`topicService.getById`). |
| `POST` | `/api/topics` | Required | `ADMIN` | Body: `{ subjectId, name, description?, order?, difficulty?, estimatedMinutes?, prerequisites? }` | `201 Topic` / `404` / `409` | Creates topic. Consumed by Admin `SubjectDetailPage`. |
| `PUT` | `/api/topics/:id` | Required | `ADMIN` | Param `id`, same body | `200 Topic` / `400` / `404` / `409` | Updates topic (same subject). Consumed by Admin `SubjectDetailPage`. |
| `DELETE` | `/api/topics/:id` | Required | `ADMIN` | Param: `id` | `204` / `404` / `503` | Transactional delete of Topic + Questions + Resources + LessonProgress; recalculates Enrollments; preserves QuizAttempts. Consumed by Admin `SubjectDetailPage`. |

### Questions (`/api/questions`)
| Method | Endpoint | Auth | Role | Request | Response | Operation & Frontend Consumer |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/questions` | Required | `ADMIN` or `STUDENT` | Query: `?topicId=` | `200 Question[]` (`ADMIN` has `correctAnswer`/`explanation`; `STUDENT` **omits** them) | Consumed by Admin (`OverviewPage`, `SubjectsPage`, `SubjectDetailPage`, `QuestionsPage`, `StudentAttemptDetailsPage`). |
| `GET` | `/api/questions/:id` | Required | `ADMIN` or `STUDENT` | Param: `id` | `200 Question` (role-projected) | Single question lookup. *(No active frontend caller).* |
| `POST` | `/api/questions` | Required | `ADMIN` | Body: `{ subjectId, topicId, question, options[4], correctAnswer (0..3), explanation?, difficulty? }` | `201 Question` | Creates MCQ question. Consumed by Admin `SubjectDetailPage`. |
| `PUT` | `/api/questions/:id` | Required | `ADMIN` | Param `id`, same body | `200 Question` | Updates question. Consumed by Admin `SubjectDetailPage`. |
| `DELETE` | `/api/questions/:id` | Required | `ADMIN` | Param: `id` | `204` | Deletes question. Consumed by Admin `SubjectDetailPage`, `QuestionsPage`. |

### Resources (`/api/resources`)
| Method | Endpoint | Auth | Role | Request | Response | Operation & Frontend Consumer |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/resources` | Required | `ADMIN` or `STUDENT` | Query: `?topicId=` | `200 Resource[]` | Consumed by Admin (`OverviewPage`, `SubjectsPage`, `SubjectDetailPage`, `ResourcesPage`). |
| `GET` | `/api/resources/:id` | Required | `ADMIN` or `STUDENT` | Param: `id` | `200 Resource` | Enrollment-gated lookup. *(No active frontend caller).* |
| `POST` | `/api/resources` | Required | `ADMIN` | Body: `{ topicId, title, description?, type?, url, estimatedMinutes? }` | `201 Resource` / `409` | Creates learning resource. Consumed by Admin `SubjectDetailPage`. |
| `PUT` | `/api/resources/:id` | Required | `ADMIN` | Param `id`, same body | `200 Resource` | Updates resource. Consumed by Admin `SubjectDetailPage`. |
| `DELETE` | `/api/resources/:id` | Required | `ADMIN` | Param: `id` | `204` | Deletes resource. Consumed by Admin `SubjectDetailPage`, `ResourcesPage`. |

### Enrollments (`/api/enrollments` & `/api/admin`)
| Method | Endpoint | Auth | Role | Request | Response | Operation & Frontend Consumer |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/enrollments` | Required | `STUDENT` | Body: `{ subjectId }` | `201 EnrichedEnrollment` / `409` | Enrolls current student. Consumed by Student `SubjectsPage`, `SubjectTopicsPage`, `enrollInSubjectThunk`. |
| `GET` | `/api/enrollments/me` | Required | `STUDENT` | — | `200 EnrichedEnrollment[]` | Lists student enrollments + progress %. Consumed by `syncProgressAfterQuiz` (`studentDataSlice.js`). |
| `GET` | `/api/enrollments/check/:subjectId` | Required | `STUDENT` | Param: `subjectId` | `200 { enrolled, enrollment }` | Membership check. *(Defined in `enrollmentService.check`, unused in UI).* |
| `GET` | `/api/enrollments/:id` | Required | `STUDENT` | Param: `id` | `200 EnrichedEnrollment` / `403` | Owner-only single enrollment. *(Defined in `enrollmentService.getById`, unused in UI).* |
| `GET` | `/api/admin/subjects/:subjectId/enrollments` | Required | `ADMIN` | Param: `subjectId` | `200 AdminEnrollment[]` | Lists subject enrollments with student summary (no `passwordHash`). *(No active frontend caller).* |

### Learning Progress (`/api/progress`)
| Method | Endpoint | Auth | Role | Request | Response | Operation & Frontend Consumer |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/progress` | Required | `STUDENT` | — | `200 { enrollments, completedTopicIds, topics }` | Progress across enrolled subjects. Consumed by `syncProgressAfterQuiz`. |
| `GET` | `/api/progress/enrollments/:enrollmentId` | Required | `STUDENT` | Param: `enrollmentId` | `200 SubjectProgressReport` / `403` | Owner-only enrollment progress. *(No active frontend caller).* |
| `GET` | `/api/progress/subjects/:subjectId` | Required | `STUDENT` | Param: `subjectId` | `200 SubjectProgressReport` / `403` | Subject progress breakdown. *(Defined in `progressService.getSubjectProgress`, unused in UI).* |
| `POST` | `/api/progress/resources/:resourceId/complete` | Required | `STUDENT` | Param: `resourceId` | `200 { topicProgress, subjectProgress, enrollment }` / `503` | Transactional resource completion + enrollment status update. Consumed by `TopicPage` / `completeResourceThunk`. |
| `POST` | `/api/progress/topics/:topicId/complete` | Required | `STUDENT` | Param: `topicId` | `200 { topicProgress, subjectProgress, enrollment }` / `400` / `503` | Transactional topic completion (enforces resources + 60% quiz gate). Consumed by `TopicPage` / `completeTopicThunk`. |

### Quiz Attempts & Analytics (`/api/quiz-attempts`, `/api/analytics`)
| Method | Endpoint | Auth | Role | Request | Response | Operation & Frontend Consumer |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/quiz-attempts` | Required | `STUDENT` | Body: `{ subjectId, topicId, quizType, questionResults: [{ questionId, subjectId?, topicId?, selectedAnswer }] }` | `201 QuizAttempt` (graded + `correctAnswer`/`explanation`) / `400` / `503` | Server-grades quiz + updates `LessonProgress` & `Enrollment` atomically. Consumed by `QuizPage` / `submitQuizAttemptThunk`. |
| `GET` | `/api/quiz-attempts` | Required | `STUDENT` | Query: `?subjectId=&topicId=&page=&limit=` | `200 QuizAttempt[]` or `{ items, pagination }` + `X-Total-Count` | Lists student's quiz history. *(Defined in `progressService.getAttempts`, replaced by GraphQL on workspace load).* |
| `GET` | `/api/quiz-attempts/:attemptId` | Required | `STUDENT` | Param: `attemptId` | `200 QuizAttempt` / `403` / `404` | Owner-only attempt detail. *(Defined in `progressService.getAttemptById`, unused in UI).* |
| `GET` | `/api/analytics/me` | Required | `STUDENT` | — | `200 StudentAnalytics` | Computes mastery, trends, review schedule, priority recommendations. Consumed by `refreshStudentAnalytics`, `syncProgressAfterQuiz`, and GraphQL analytics fallback. |

### Admin Oversight (`/api/admin`)
All endpoints require `requireAuth` + `requireRole('ADMIN')`.
| Method | Endpoint | Request | Response | Operation & Frontend Consumer |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/admin/students` | — | `200 StudentRow[]` (`subjects: []`, `latestScore: null`) | Consumed by Admin `OverviewPage`, `StudentsPage`. |
| `GET` | `/api/admin/students/metrics` | — | `200 { activeStudents, averageAccuracy }` | Consumed by Admin `OverviewPage`. |
| `GET` | `/api/admin/students/:id` | Param: `id` | `200 StudentDetail` | Consumed by Admin `StudentDetailPage`, `StudentAttemptDetailsPage`. |
| `GET` | `/api/admin/students/:id/enrollments` | Param: `id` | `200 EnrichedEnrollment[]` | Defined in `studentService.getEnrollments` (unused in UI). |
| `GET` | `/api/admin/students/:id/progress` | Param: `id` | `200 StudentProgress` | Defined in `studentService.getProgress` (unused in UI). |
| `GET` | `/api/admin/students/:id/quiz-attempts` | Param `id`, Query `?subjectId=&topicId=&page=&limit=` | `200 QuizAttempt[]` or `{ items, pagination }` | Consumed by Admin `StudentDetailPage`. |
| `GET` | `/api/admin/students/:id/quiz-attempts/:attemptId` | Params `id`, `attemptId` | `200 QuizAttempt` | Consumed by Admin `StudentAttemptDetailsPage`. |
| `PATCH` | `/api/admin/students/:id/block` | Param: `id` | `200 StudentSummary` | Blocks student & increments `tokenVersion`. Consumed by `StudentsPage`, `StudentDetailPage`. |
| `PATCH` | `/api/admin/students/:id/unblock` | Param: `id` | `200 StudentSummary` | Unblocks student. Consumed by `StudentsPage`, `StudentDetailPage`. |
| `GET` | `/api/admin/quiz-attempts` | Query `?studentId=&subjectId=&topicId=&page=&limit=` | `200 QuizAttempt[]` or `{ items, pagination }` + `X-Total-Count` | Defined in `studentService.getAllAttempts` (unused in UI). |
| `GET` | `/api/admin/quiz-attempts/:attemptId` | Param: `attemptId` | `200 QuizAttempt` | Defined in `studentService.getAttemptById` (unused in UI). |
| `GET` | `/api/admin/reports` | — | `200 { summary, subjects, topics }` | Consumed by Admin `ReportsPage`. |

---

## 2. GraphQL API Inventory (`POST /api/graphql`)

* **Server Integration**: `@apollo/server` (`^5.5.4`) + `@as-integrations/express4` (`^1.1.2`), mounted via `router.post('/', requireAuth, requireRole(ROLES.STUDENT), ...)` in `learnx-api/src/modules/graphql/graphql.routes.js`.
* **Context**: `{ user: req.user, loaders: { getEnrolledSubjectIds } }`.
* **Validation & Hardening**: `createReadOnlyOperationRule()` (blocks mutations/subscriptions), `createDepthLimitRule(7)`, `createComplexityLimitRule(1000, 40)`, `ApolloServerPluginLandingPageDisabled()`, `introspection: env.NODE_ENV !== 'production'`, plus global `verifyAllowedOrigin` CSRF guard.

### Schema Summary (`graphql.schema.js`)
* **Scalars & Enums**: `DateTime`, `EnrollmentStatus` (`ENROLLED`, `IN_PROGRESS`, `COMPLETED`), `QuizType` (`SUBJECT`, `TOPIC`), `UserRole` (`STUDENT`, `ADMIN`).
* **Queries**: `studentWorkspace: StudentWorkspace!` (zero arguments).
* **Mutations**: None (read-only).
* **`StudentWorkspace` Fields**:
  * `subjects: [Subject!]!` -> `listSubjects()`
  * `enrollments: [Enrollment!]!` -> `listStudentEnrollments(studentId)`
  * `topics: [Topic!]!` -> `listTopics({ enrolledSubjectIds })`
  * `questions: [StudentQuestion!]!` -> `listQuestions({ enrolledSubjectIds }, ROLES.STUDENT)` (`StudentQuestion` omits `correctAnswer` and `explanation`)
  * `resources: [Resource!]!` -> `listResources({ enrolledSubjectIds })`
  * `progress: [TopicProgress!]!` -> `getAllStudentProgress(studentId).topics`
  * `attempts: [QuizAttempt!]!` -> `queryQuizAttempts({ studentId }).items`
  * `analytics: StudentAnalytics` -> `computeStudentAnalytics(studentId)`

### Assessment of Existing `studentWorkspace` GraphQL Implementation
1. **Replaces 8 parallel REST reads**: Yes — `fetchStudentWorkspace` in `studentDataSlice.js` now makes 1 `POST /api/graphql` request via `graphqlService.getStudentWorkspace()` instead of 8 `Promise.all` REST requests.
2. **Duplicates business logic?**: No — resolvers delegate directly to existing service functions and `getEnrolledSubjectIds`.
3. **N+1 / Redundant Query Risks**:
   * **Solved for enrollment-gated content**: `topics`, `questions`, and `resources` share a per-request memoized `context.loaders.getEnrolledSubjectIds()` promise (1 `Enrollment.find` call instead of 3).
   * **Remaining cross-resolver redundancy**: When all fields of `studentWorkspace` are queried together, `listStudentEnrollments`, `getAllStudentProgress`, `computeStudentAnalytics`, and `loaders.getEnrolledSubjectIds` each independently query `Enrollment`, `Subject`, `Topic`, and `LessonProgress` (4 `Enrollment.find` calls in total, plus duplicate `Subject`/`Topic`/`Resource` reads). Not an N+1 per item (all use `$in` batches), but cross-field duplication inside a full workspace query.
4. **Frontend Consumer**: `learnx-mfe/packages/shared/src/services/graphqlService.js` (`STUDENT_WORKSPACE_QUERY`), invoked solely by `fetchStudentWorkspace` in `apps/student/src/store/studentDataSlice.js`.
