# LearnX — Testing & Quality Audit (Phase 0)

---

## 1. Test Frameworks, Configs & Database Isolation

| Layer | Framework | Config / Setup | Test Isolation Strategy |
| :--- | :--- | :--- | :--- |
| **Backend (`learnx-api`)** | Vitest `^4.1.12` + Supertest `^7.0.0` + Mongoose | `learnx-api/vitest.config.js` (`environment: 'node'`, `fileParallelism: false`, `testTimeout: 15000`, `hookTimeout: 15000`) | Phase 1, `phase2.curriculum-crud`, `phase3.enrollment-auth`, `phase4.analytics-admin` connect to standalone MongoDB (`learnx_test_*`) and wipe collections in `beforeEach`; Phase 2/3/4/6/7 transaction & security suites spawn isolated ephemeral single-node `rs0` `mongod` instances on ports `27018`–`27023` via `tests/helpers/replicaSetHelper.js` using temp dirs in `os.tmpdir()`. |
| **Frontend (`learnx-mfe`)** | Vitest `^4.1.11` + React Testing Library `^16.3.3` + `jsdom` | `learnx-mfe/vitest.config.js` (`@vitejs/plugin-react`, `@shared` alias, no federation plugin, `vitest.setup.js`) | Pure unit/component tests; API services, hooks (`useLearnxData`, `useAuth`), or `global.fetch` are mocked via `vi.mock` / `vi.fn()`. |
| **E2E (`learnx-mfe/e2e`)** | Playwright `^1.65.2` (system Chrome `channel: 'chrome'`) | `learnx-mfe/playwright.config.js` + `e2e/global-setup.mjs` (`workers: 1`) | Spawns ephemeral replica set (`port: 27025`, `learnx_phase6_e2e`), real `learnx-api` (`:8080`, `REQUIRE_TRANSACTIONS=true`), and Vite `preview` builds (`:5000`, `:5001`, `:5002`). Requires prior `npm run build`. |

---

## 2. Verified Test Commands & Latest Observed Results

*Note: All Vitest commands below were verified directly after the GraphQL Phase 7 integration with zero source modifications in Phase 0.*

| Suite | Command | Verified Result | Notes |
| :--- | :--- | :--- | :--- |
| **Backend (`learnx-api`)** | `npm --prefix learnx-api test` *(requires `BypassSandbox: true` / host access for MongoDB ports & `mongod.exe`)* | **10 files passed, 1 failed (11 files)**; **66 passed, 1 failed (67 tests)** | All Phase 2, 3, 4, 6, 7 (`phase7.graphql-workspace.test.js`: 6/6) and `phase1.seeder-utils.test.js` (8/8) passed. **Pre-existing failure**: `tests/phase1.auth-health.test.js:253` fails (`403` vs `204` for `Origin: http://localhost:5002`) — see Section 2A root-cause investigation below. |
| **Frontend (`learnx-mfe`)** | `npm --prefix learnx-mfe run test:run` | **17 files passed (17)**; **103 passed (103 tests)** | Covers Host (1 file, 3 tests), Admin (2 files, 4 tests), Student (7 files, 47 tests), Shared (7 files, 49 tests). |
| **Frontend Build** | `npm --prefix learnx-mfe run build` | **Passed (`exit code 0`)** | Built `admin`, `student`, and `host` into `learnx-mfe/dist/`. |
| **Playwright E2E** | `npm --prefix learnx-mfe run test:e2e` | **NOT VERIFIED in Phase 0** | `e2e/learnx-e2e.spec.js` (4 tests) was inspected statically, not executed during Phase 0. |

### 2A. Root-Cause Analysis: Existing CORS Test Failure (`tests/phase1.auth-health.test.js:253`)

* **Failing Assertion**: `POST /api/auth/logout` with authenticated `learnx_token` cookie and `Origin: http://localhost:5002` expects HTTP `204`, but receives HTTP `403` (`Cross-origin request blocked`).
* **Evidence Collected**:
  1. In `learnx-api/.env`, `CORS_ALLOWED_ORIGINS` is split across **three unquoted lines**:
     ```env
     CORS_ALLOWED_ORIGINS=http://localhost:5000,
                          http://localhost:5001,
                          http://localhost:5002
     ```
  2. `src/config/env.js:4` runs `dotenv.config({ quiet: true })` from `process.cwd()`. When `npm test` runs with `cwd=learnx-api/`, `dotenv` stops parsing unquoted `CORS_ALLOWED_ORIGINS` at the first newline (`"http://localhost:5000,"`), so `loadEnv()` (`env.js:57-59`) produces `env.allowedOrigins = ["http://localhost:5000"]` (verified directly via `node -e` with `cwd=learnx-api`, whereas from repo root without `.env` it defaults to `["http://localhost:5000","http://localhost:5001","http://localhost:5002"]`).
  3. `tests/phase1.auth-health.test.js:12-31` calls `buildTestApp()` -> `createApp()` without passing `options.allowedOrigins` (unlike `phase6.security.test.js:43` and `phase7.graphql-workspace.test.js:194`), so it relies on ambient `env.allowedOrigins`.
* **Policy & Middleware Verdict**:
  * **Test expectation is correct**: `http://localhost:5000`, `5001`, and `5002` are all intended local MFE origins per `.env.example:16` and `env.js:28`.
  * **Middleware behavior is correct**: `verifyAllowedOrigin` (`src/middleware/csrfOriginMiddleware.js:12-27`) rightly returns `403` when `http://localhost:5002` is missing from `allowedOrigins`.
  * **Defect Classification**: Both a local `.env` formatting defect AND a test-isolation / `cwd`-dependent `dotenv` fragility.
* **Recommended Correction (Not Applied in Phase 0)**: Fix `CORS_ALLOWED_ORIGINS` in `learnx-api/.env` onto a single line matching `.env.example` (and clean up duplicate `REQUIRE_TRANSACTIONS` lines), and pass explicit `allowedOrigins` in `tests/phase1.auth-health.test.js` `buildTestApp()`.

---

## 3. Existing Test Inventory

### Backend (`learnx-api/tests/` — 11 files, 67 tests)
* `phase1.auth-health.test.js` (13): `/api/health`, `/api/auth/register` (role lock, duplicate `409`, Zod `400`), `/login`, `/me`, `/logout`, blocked user `403` + live revocation, `requireRole`, `$ne` sanitization, CSRF origin check (1 failing locally), auth rate limiter `429`.
* `phase1.seeder-utils.test.js` (8): `seedDemoAccounts` skip/seed/idempotency, `loadEnv` prod secret check & seeding flags, `objectId`, standalone `withTransaction` `503` vs non-required.
* `phase2.cascade-transactions.test.js` (5): Subject & Topic cascade deletes, transaction rollback via `vi.spyOn(Subject|Topic, 'deleteOne')`, standalone `503` guard.
* `phase2.curriculum-crud.test.js` (7): Subject public/admin/search/pagination, Topic CRUD & enrollment read, Question role projection (student hides `correctAnswer`/`explanation`), Resource CRUD, `seedCurriculum`.
* `phase3.enrollment-auth.test.js` (5): Enrollment creation, `409` duplicate at API & MongoDB index, cross-student `403` IDOR, admin enrollment inspection, `requireEnrollmentFor` gating.
* `phase3.progress-transactions.test.js` (6): Idempotent resource completion, 60% quiz gate & topic/subject completion %, zero-topic rule, mid-transaction rollbacks, standalone `503`.
* `phase4.analytics-admin.test.js` (3): Student empty & populated analytics (trends, 14-day review due, priority, cross-student isolation), admin oversight/reports/block revocation.
* `phase4.hardening-verification.test.js` (5): Topic delete preserving `QuizAttempt` snapshots without ghost analytics, `activeStudents` definition, scoring edge cases (`1/3`, `5/6`, `-1`, `null`, invalid bounds), rollback checks.
* `phase4.quiz-grading-progress.test.js` (5): Server grading ignoring tampered client scores, validation rejections, `TOPIC` & `SUBJECT` quiz progress integration, rollback, standalone `503`.
* `phase6.security.test.js` (4): Logout `tokenVersion` replay rejection, cross-student IDOR across 6 domains, malformed ObjectIds + Admin RBAC, NoSQL injection & registration role lock.
* `phase7.graphql-workspace.test.js` (6): Full `studentWorkspace` query, selective field fetch skipping unused DB lookups, unauth/revoked/blocked/ADMIN rejection, CSRF `Origin` check on `POST /api/graphql`, blocked `correctAnswer`/`explanation`/args/mutations/syntax/depth/alias/complexity limits, REST coexistence.

### Frontend (`learnx-mfe/` — 17 files, 103 tests)
* **Host** (`HostRouting.test.jsx`: 3): `PublicSubjectPage`, `NotFoundPage`, `RoleAccessDenied`.
* **Admin** (`AdminPages.test.jsx`: 3; `SubjectDetailPage.test.jsx`: 1): `StudentsPage` block toggle, `StudentDetailPage`, `ReportsPage`, `SubjectDetailPage` keyboard tab switch.
* **Student** (`DashboardPage.test.jsx`: 6; `EnrollmentFlows.test.jsx`: 4; `LearningPathPage.test.jsx`: 7; `QuizAttemptDetailsPage.test.jsx`: 9; `QuizHistoryPage.test.jsx`: 5; `QuizPage.test.jsx`: 12; `studentDataSlice.test.jsx`: 4): Covers core student pages, timer auto-submit, server-graded review, GraphQL workspace loading, analytics fallback, and REST progress/quiz thunks.
* **Shared** (`Badge.test.jsx`: 6; `Modal.test.jsx`: 5; `apiClient.test.js`: 8; `graphqlService.test.js`: 4; `learningPathService.test.js`: 17; `services.test.js`: 4; `useAuth.test.js`: 5).

---

## 4. Explicit Coverage Gaps by Risk Area

| Area | Verified Coverage | Identified Gaps |
| :--- | :--- | :--- |
| **Authentication** | Core register/login/me/logout/block tested | Malformed/expired JWT cookie handling, `Authorization: Bearer` header fallback, `POST /api/auth/register` rate limiter `429`, `POST /api/auth/logout` when unauthenticated; Frontend `AuthPage.jsx` & `LoginPage.jsx` have zero Vitest unit tests. |
| **Authorization & RBAC** | `ADMIN` vs `STUDENT` tested across REST & GraphQL | `AdminApp.jsx` & `useAdminAuth.js` (`RoleAccessDenied`), `StudentApp.jsx` role guard & `resetStudentData` on auth change untested in Vitest; Host `remotes.jsx` & `main.jsx` untested in Vitest. |
| **IDOR Protection** | Student-to-student enrollment, progress, attempt, topic, question, resource IDOR tested | `GET /api/admin/students/:id` `400`/`404`, `PATCH .../block` on nonexistent/`ADMIN` target, `GET /api/admin/quiz-attempts/:attemptId` `404`/`400` untested. |
| **Enrollment Ownership** | `GET /api/enrollments/:id`, `/api/progress/enrollments/:id`, `requireEnrollmentFor` tested | Direct `PUT`/`DELETE` cascade edge cases (`DELETE /api/resources/:id` & `DELETE /api/questions/:id` effects on `LessonProgress`), `GET /api/questions?subjectId=` behavior untested. |
| **Quiz Grading & Answer Security** | Server grading, rounding, invalid bounds, pre-quiz answer stripping (REST & GraphQL) tested | `QuizAnswerReview.jsx` untested directly in isolation; partial GraphQL error handling for `analytics` untested end-to-end on backend. |
| **Progress Calculations** | 60% quiz gate, resource completion, subject completion % tested | Frontend `ProgressPage.jsx` completely untested in Vitest; `enrollInSubjectThunk` untested in `studentDataSlice.test.jsx`. |
| **Database Transactions** | Real replica-set rollbacks tested on cascade deletes, progress, quizzes | `server.js` startup/shutdown & `connectDatabase(..., { requireTransactions: true })` rejection against standalone MongoDB untested; PostgreSQL `withPgTransaction` & isolated PG integration test suite will be added in Phase 1 (infrastructure only). |
| **Duplicate Likes & Follows** | **Not implemented / zero tests** | Social features (`post_likes`, `user_follows`) do not exist yet; must be covered by DB unique-constraint + API concurrency tests when introduced. |
| **GraphQL Authorization** | Unauth, blocked, `ADMIN`, CSRF origin, depth/complexity/alias, sensitive fields tested | `studentWorkspace` for empty-state student (0 enrollments) & `GET /api/graphql` rejection (`404`) not explicitly asserted in `phase7.graphql-workspace.test.js`. |
| **Untested Frontend Pages/Components** | Core Student pages & shared math covered | Zero Vitest tests for Admin `OverviewPage`, `SubjectsPage`, `QuestionsPage`, `ResourcesPage`, `StudentAttemptDetailsPage`, `SettingsPage`, Host `Landing` + 9 subcomponents, `Shell.jsx`, `RecordForm.jsx`, `useApiStatus.js`, `authService.js`, `topicService.js`, `questionService.js`, `resourceService.js`. |
