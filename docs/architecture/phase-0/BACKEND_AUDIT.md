# LearnX — Backend Audit (`learnx-api/`) (Phase 0)

---

## 1. Entry Point, Express Setup & Middleware Order

* **Entry Point (`src/server.js:7-44`)**: `bootstrap()` calls `connectDatabase(env.MONGO_URI, { requireTransactions: env.REQUIRE_TRANSACTIONS })`, runs `seedDemoAccounts()` and `seedCurriculum()`, creates the Express app via synchronous `createApp()`, and starts `app.listen(env.PORT)` with `SIGINT`/`SIGTERM` handlers.
* **Express Version**: `express: ^4.21.2` (Express 4, `learnx-api/package.json`).
* **Express App Factory (`src/app.js:25-69`)**:
  1. `helmet()` (`L29`) — security HTTP headers.
  2. `cors(...)` (`L30-L42`) — checks `Origin` against `allowedOrigins`, sets `credentials: true`, permits `GET, POST, PUT, PATCH, DELETE, OPTIONS`, headers `Content-Type, Authorization`. *(Note: does not expose `X-Total-Count` via `exposedHeaders`.)*
  3. `express.json({ limit: '100kb' })` (`L43`) — JSON body parser capped at 100 KB.
  4. `cookieParser()` (`L44`) — populates `req.cookies`.
  5. `sanitizeRequest` (`L45`, `src/middleware/sanitizeMiddleware.js:5-25`) — recursively strips keys starting with `$` or containing `.` from `req.body`, `req.query`, and `req.params`.
  6. `verifyAllowedOrigin(allowedOrigins)` (`L46`, `src/middleware/csrfOriginMiddleware.js:12-43`) — for `POST/PUT/PATCH/DELETE` requests carrying `req.cookies[env.COOKIE_NAME]`, blocks untrusted `Origin`/`Referer` headers with `403`.
  7. **Mounted Module Routers (`L48-L60`)**:
     * `/api/health` -> `healthRouter`
     * `/api/auth` -> `createAuthRouter({ authRateLimitMax })`
     * `/api/subjects` -> `subjectRouter`
     * `/api/topics` -> `topicRouter`
     * `/api/questions` -> `questionRouter`
     * `/api/resources` -> `resourceRouter`
     * `/api/enrollments` -> `enrollmentRouter`
     * `/api/progress` -> `progressRouter`
     * `/api/quiz-attempts` -> `quizAttemptRouter`
     * `/api/analytics` -> `analyticsRouter`
     * `/api/graphql` -> `createGraphqlRouter()`
     * `/api/admin` -> `adminEnrollmentRouter`, `adminRouter`
  8. `options.registerExtraRoutes(app)` (`L61-L63`) — test hook.
  9. `notFoundHandler` (`L65`) -> `404 ApiError`.
  10. `errorHandler` (`L66`, `src/middleware/errorHandler.js:10-35`) -> formats `ApiError`, MongoDB `11000` (`409`), Mongoose `CastError` (`400`), `entity.parse.failed` (`400`), and `>= 500` generic `500` payloads into `{ timestamp, status, message, fieldErrors }`.

---

## 2. Authentication, Authorization & Validation Mechanics

* **Authentication (`src/middleware/authMiddleware.js:7-49`)**:
  * `extractToken(req)` checks `req.cookies[env.COOKIE_NAME]` (`learnx_token`) first, then `Authorization: Bearer <token>`.
  * `requireAuth` verifies JWT via `jwt.verify(token, env.JWT_SECRET)`, loads `User.findById(payload.sub)` from MongoDB on every authenticated request, verifies `user.tokenVersion === payload.tokenVersion`, and rejects `user.blocked === true` with `403 'access denied from the admin'` (clearing the cookie).
* **RBAC (`authMiddleware.js:54-65`)**: `requireRole(...roles)` checks `req.user` (`401`) and `allowed.has(req.user.role)` (`403`).
* **Enrollment Guard (`src/middleware/enrollmentMiddleware.js:44-114`)**:
  * `requireEnrollmentFor(mode, paramName)`: `ADMIN` bypasses; non-`STUDENT` fails with `403`.
  * Targeted modes (`subjectParam`, `topicParam`, `questionParam`, `resourceParam`) verify parent existence (`404`) and call `assertStudentEnrolled(req.user.id, subjectId)` (`403` if unenrolled).
  * Query modes (`subjectQuery`, `topicQuery`): if filter query param is supplied, checks enrollment for that subject (`403` if unenrolled); if unfiltered, attaches `req.enrolledSubjectIds = await getEnrolledSubjectIds(req.user.id)` so services return only enrolled content.
* **Validation (`src/middleware/validateMiddleware.js`)**:
  * `validateBody(schema)` parses `req.body` with Zod and assigns `req.body = result.data` (`400 'Validation failed'` + flat `fieldErrors` map).
  * `validateQuery(schema)` parses `req.query` and writes `req.validatedQuery = result.data`.
  * `validateObjectIdParam(paramName)` calls `assertObjectId` (`src/utils/objectId.js:7-19`: requires exact 24-char lowercase hex MongoDB ObjectId string).

---

## 3. Domain Modules & Core Business Logic to Preserve

| Domain Module | Key Files | Critical Business Logic to Preserve |
| :--- | :--- | :--- |
| **Auth** | `src/modules/auth/*` | Username normalized (`trim().toLowerCase()`); `registerStudent` ignores client roles and forces `STUDENT`; `bcryptjs` 10 rounds; login rejects `blocked` (`403`); JWT carries `{ sub, role, tokenVersion }`; logout bumps `tokenVersion` and clears `HttpOnly`, `SameSite=Lax` cookie; 15-min rate limiter (`30` max outside tests). |
| **Subjects** | `src/modules/subjects/*` | Case-insensitive unique name (`collation: { locale: 'en', strength: 2 }`); search across `name` and `description` + `difficulty` + pagination (`max 50`); `deleteSubjectCascade` atomically deletes Subject -> Resources -> Questions -> Topics -> LessonProgress -> Enrollments -> QuizAttempts inside a transaction. |
| **Topics** | `src/modules/topics/*` | Ordered by `{ order: 1, createdAt: 1, _id: 1 }`; case-insensitive unique name per `subjectId`; `updateTopic` forbids moving topic across subjects; `deleteTopicCascade` atomically deletes Questions, Resources, LessonProgress, recalculates Enrollments, and **preserves QuizAttempts** as immutable snapshots. |
| **Questions** | `src/modules/questions/*` | Exactly 4 options; `correctAnswer` `0..3`; `topicId` must belong to `subjectId`; **student responses strictly exclude `correctAnswer` & `explanation`** via `-correctAnswer -explanation` projection + `serializeQuestionForRole`. |
| **Resources** | `src/modules/resources/*` | URL validated (`http:`/`https:`); case-insensitive unique `title` per `topicId`; `listResources` filters via `Topic` when scoped to `enrolledSubjectIds`. |
| **Enrollments** | `src/modules/enrollments/*` | Only `STUDENT` can enroll; unique `(studentId, subjectId)` (`409` duplicate); `enrichEnrollments` computes `totalTopicsCount`, `completedTopicsCount`, `progressPercent`, and attaches `subject`. |
| **Progress** | `src/modules/progress/*` | `completeResource` is idempotent, updates `lastAccessedAt`, transitions `ENROLLED -> IN_PROGRESS`, does **not** complete topic; `completeTopic` requires all valid topic resources completed AND (if topic has questions) `quizPassed` (`>= 60%`); `recalculateEnrollmentStatus` sets `COMPLETED` only when `totalTopicsCount > 0` and all topics completed. |
| **Quizzes** | `src/modules/quizzes/*` | `submitQuizAttempt` runs inside transaction; rejects duplicate `questionId`s, cross-subject/cross-topic questions, and invalid `selectedAnswer` (`-1..3`); grades server-side (`Math.round(correct * 100 / total)`); persists `QuizAttempt`; updates `LessonProgress` (`bestQuizScore`, `lastQuizScore`, auto-completes topic if eligible) & `Enrollment` atomically. |
| **Analytics** | `src/modules/analytics/*` | `computeStudentAnalytics` computes `studentSummary`, `enrollmentStats`, `quizStats`, and `mastery` (thresholds `80`/`60`, chronological history, trends `improving`/`declining`/`stable`, `14`-day `isReviewDue`, prerequisite gap parsing, weighted `0..100` priority score, top 5 recommendations). |
| **Admin** | `src/modules/admin/*` | All routes gated by `requireRole('ADMIN')`; `setStudentBlockedStatus(..., true)` bumps `tokenVersion` for instant revocation; `getAdminStudentMetrics` counts `activeStudents` strictly as distinct students with `QuizAttempt`s; `getAdminReports` aggregates enrollments, completed courses, quiz averages, and topic `< 60%` weakness counts. |

---

## 4. GraphQL Implementation (`src/modules/graphql/`)

* **Server (`graphql.routes.js`)**: Uses `@apollo/server` (`^5.5.4`) + `@as-integrations/express4` (`^1.1.2`) + `graphql` (`^16.15.0`). Disables HTML landing page (`ApolloServerPluginLandingPageDisabled`), enables introspection outside `production`, masks `INTERNAL_SERVER_ERROR` stack details, and starts `server.start()` eagerly inside a lazy `middlewarePromise` so `createApp()` stays synchronous.
* **Endpoint Security**: Mounted on `router.post('/', requireAuth, requireRole(ROLES.STUDENT), ...)` under `/api/graphql`. Context builds `{ user: req.user, loaders: createRequestLoaders(req.user?.id) }`.
* **Validation (`graphql.validation.js`)**: Enforces `createReadOnlyOperationRule()` (blocks mutations/subscriptions with `400`), `createDepthLimitRule(7)`, and `createComplexityLimitRule(1000, 40)`.
* **Schema & Resolvers (`graphql.schema.js`, `graphql.resolvers.js`)**:
  * Custom `DateTime` scalar ensures `Date` objects serialize as ISO-8601 strings matching Express `res.json()`.
  * `Query.studentWorkspace` verifies `context.user` (`STUDENT`, not blocked) and returns `{ studentId, role }`, letting Apollo run only requested field resolvers in parallel.
  * `StudentWorkspace.topics`, `.questions`, and `.resources` share `context.loaders.getEnrolledSubjectIds()` (1 `Enrollment.find` call instead of 3).
  * **Important Observation**: When the full `studentWorkspace` query runs (including `enrollments`, `progress`, and `analytics`), `Enrollment.find` still runs 4 times (`listStudentEnrollments`, `getAllStudentProgress`, `computeStudentAnalytics`, and `loaders.getEnrolledSubjectIds`), and `Subject`/`Topic`/`Resource` are queried independently by those services.

---

## 5. Transaction Mechanics, Seeders & Background Jobs

* **Transactions (`src/utils/transaction.js` & `src/config/database.js`)**:
  * `detectTransactionSupport()` checks MongoDB `hello` command (`setName` or `msg === 'isdbgrid'`).
  * `withTransaction(work, { required })`: when `required: true` on standalone MongoDB, throws `503 ApiError`; on a replica set, runs `session.withTransaction(...)`.
* **Seeders (`src/seed/`)**: Run automatically on `server.js` startup only when `env.shouldSeedDemoAccounts` is true (`NODE_ENV === 'development'` or `SEED_DEMO_ACCOUNTS=true`). Both `seedDemoAccounts` and `seedCurriculum` are idempotent.
* **Background Jobs / External Integrations**: **None** (no cron jobs, queues, email providers, or third-party webhooks).

---

## 6. Minor Backend Discrepancies / Technical Debt Noted

1. `admin.service.js:206` hardcodes `< 60` in `$cond` instead of importing `PASSING_TOPIC_SCORE` / `MASTERY_THRESHOLDS.developing`.
2. `listStudentsForAdmin` returns `subjects: []` and `latestScore: null` (`admin.service.js:61,64`) while detail/block endpoints compute both via `computeStudentAnalytics`.
3. `setStudentBlockedStatus` (`admin.service.js:139-150`) and `getStudentDetailForAdmin` (`admin.service.js:98-113`) perform redundant `User` / `Enrollment` / `Topic` queries.
4. `topicPayloadSchema` (`topic.schema.js:19-25`) applies `z.coerce.number()` before `.nullable()`, turning `null` or `''` into `0` instead of default `1`.
5. `curriculumSeeder.js` defines unused `key` strings on Java topic fixtures (`L15, 42, 76, 103, 130`).
6. `httpUrlSchema` (`validationSchemas.js:9-23`) omits a `2000`-char max check enforced on `Resource.url` (`resource.model.js:40`).
