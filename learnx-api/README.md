# LearnX API (`learnx-api`)

Node.js + Express.js + Apollo Server + PostgreSQL (`pg`) modular monolith backend for LearnX.

## Running Locally

1. Copy `.env.example` to `.env` and set `PGPASSWORD`:
   ```powershell
   Copy-Item .env.example .env
   ```
2. Ensure PostgreSQL is running locally (`localhost:5432`, databases `learnx` and `learnx_test`). You can start PostgreSQL via `docker compose up -d` from the repository root or use a local Windows PostgreSQL service.
3. Install dependencies, run PostgreSQL migrations (`0001`–`0005`), and start the server:
   ```powershell
   npm install
   npm run db:migrate
   npm run dev
   ```
4. Verify health and readiness:
   - `GET http://localhost:8080/api/health`
   - `GET http://localhost:8080/api/health/ready`

## Database Architecture & Transactions

- **Sole Runtime Database**: PostgreSQL (`pg` connection pool in `src/config/postgres.js`), versioned via `node-pg-migrate` SQL migrations in `src/database/migrations/`.
- **ACID Transactions**: Atomic multi-table workflows (`DELETE /api/subjects/:id`, `DELETE /api/topics/:id`, `POST /api/progress/resources/:resourceId/complete`, `POST /api/progress/topics/:topicId/complete`, `POST /api/quiz-attempts`) execute inside PostgreSQL `BEGIN ... COMMIT` / `ROLLBACK` transactions via `withPgTransaction()` in `src/utils/postgresTransaction.js` with consistent row lock ordering.
- **Compatibility IDs**: PostgreSQL tables use `UUID` internal primary keys paired with unique 24-character hexadecimal compatibility identifiers (`legacy_mongo_id` mapped via `allocateTransitionalMongoId()`) to preserve existing REST, GraphQL, and `learnx-mfe` string ID contracts.

## Implemented API Phases (1–4)

- **Phase 1 — Health & Auth**: `GET /api/health`, `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout`
- **Phase 2 — Curriculum Domain**:
  - Public catalog: `GET /api/subjects` (`?q=&search=&difficulty=&page=&limit=`), `GET /api/subjects/:id`
  - Admin-only writes: `POST/PUT/DELETE /api/subjects`, `/api/topics`, `/api/questions`, `/api/resources`
  - Role-projected questions: `STUDENT` responses omit `correctAnswer` and `explanation`
- **Phase 3 — Enrollment, Content Authorization & Progress**:
  - `POST /api/enrollments` (`STUDENT`), `GET /api/enrollments/me`, `GET /api/enrollments/check/:subjectId`, `GET /api/enrollments/:id`
  - `GET /api/admin/subjects/:subjectId/enrollments` (`ADMIN`)
  - Enrollment authorization (`requireEnrollmentFor`) enforced on protected curriculum & progress endpoints (`ADMIN` bypasses)
  - Progress APIs (`STUDENT`): `GET /api/progress`, `GET /api/progress/enrollments/:enrollmentId`, `GET /api/progress/subjects/:subjectId`, `POST /api/progress/resources/:resourceId/complete`, `POST /api/progress/topics/:topicId/complete`
- **Phase 4 — Quiz Grading, History, Analytics & Admin Oversight**:
  - Student quizzes: `POST /api/quiz-attempts` (server-authoritative grading + atomic `LessonProgress` & `Enrollment` sync), `GET /api/quiz-attempts` (`?subjectId=&topicId=&page=&limit=`), `GET /api/quiz-attempts/:attemptId`
  - Student analytics: `GET /api/analytics/me` (enrollment stats, quiz stats, mastery thresholds 80/60, 14-day review schedule, trends, priority recommendations)
  - Admin oversight & reports: `GET /api/admin/students`, `GET /api/admin/students/metrics`, `GET /api/admin/students/:id`, `/enrollments`, `/progress`, `/quiz-attempts`, `PATCH .../block`, `PATCH .../unblock`, `GET /api/admin/quiz-attempts`, `GET /api/admin/quiz-attempts/:attemptId`, `GET /api/admin/reports`
- **Selective GraphQL Workspace Query (`POST /api/graphql`)**:
  - Express 4-compatible Apollo Server integration (`@apollo/server` + `@as-integrations/express4`) exposing the read-only `studentWorkspace` query (`subjects`, `enrollments`, `topics`, `questions`, `resources`, `progress`, `attempts`, `analytics`)
  - Enforces `requireAuth` (`learnx_token` cookie, `tokenVersion`, `blocked` rejection), `requireRole('STUDENT')`, CSRF `Origin` checks, enrollment scoping, `StudentQuestion` projection (omitting `correctAnswer` and `explanation`), and query depth/complexity/alias validation limits while keeping all writes and CRUD on REST.

## Running Automated Tests

```powershell
npm test
```
