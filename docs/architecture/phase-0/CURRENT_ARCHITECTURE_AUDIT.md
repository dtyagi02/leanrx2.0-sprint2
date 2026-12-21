# LearnX — Current Architecture Audit (Phase 0)

> **Scope & Accuracy Notice**: All findings below are directly verified from the repository source files, configs, and test runs. No application source code or dependencies were modified during Phase 0.

---

## 1. Repository & Workspace Layout

| Path | Role | Runtime Status |
| :--- | :--- | :--- |
| `learnx-api/` | Node.js + Express 4 + Mongoose/MongoDB + Apollo Server modular monolith backend (`type: "module"`) | **Active** (port `8080`) |
| `learnx-mfe/` | React 19 + Vite 7 + Module Federation frontend workspace (`host`, `admin`, `student`, `packages/shared`) | **Active** (ports `5000`, `5001`, `5002`) |
| `assig2/` | Legacy Java 21 + Spring Boot `4.1.1` Maven backend (MySQL/H2 + JPA + Spring Security) | **Retired / Reference Only** (contains leftover H2 DB files, `.class` files, and `curl` cookie/txt scratch files) |
| `API_DOCUMENTATION.md`, `ARCHITECTURE.md`, `MIGRATION.md`, `README.md`, `TESTING.md` | Root documentation files | Active (contain several documented discrepancies noted below) |
| `package-lock.json`, `node_modules/` (root) | Empty root lockfile (`packages: {}`) and directory | Unused root artifact (actual dependencies live in `learnx-api/package.json` and `learnx-mfe/package.json`) |

### Infrastructure, Docker & CI/CD
* **Docker / Containers**: None present (`Dockerfile`, `docker-compose*.yml` do not exist).
* **CI/CD / Deployment Configs**: None present (no `.github/workflows/`, `nginx*`, or `Procfile` found).

---

## 2. Actual System Topology

```mermaid
flowchart LR
    Browser["Browser Client"]

    subgraph MFE["learnx-mfe (React 19 + Vite 7)"]
        Host["Host Shell :5000\napps/host (Landing, Catalog, Router)"]
        Admin["Admin Remote :5001\napps/admin (remoteEntry.js)"]
        Student["Student Remote :5002\napps/student (remoteEntry.js + Redux)"]
        Shared["packages/shared\n(Design System, Services, useAuth, apiClient, graphqlService)"]
    end

    subgraph API["learnx-api :8080 (Node.js + Express 4 Modular Monolith)"]
        GlobalMW["Global Middleware\nhelmet -> cors -> json(100kb) -> cookieParser -> sanitizeRequest -> verifyAllowedOrigin"]
        REST["REST Routers\n/api/auth, /api/subjects, /api/topics, /api/questions,\n/api/resources, /api/enrollments, /api/progress,\n/api/quiz-attempts, /api/analytics, /api/admin, /api/health"]
        GQL["Apollo Server v5 (@as-integrations/express4)\nPOST /api/graphql (studentWorkspace query only)"]
        Services["Domain Services\n(Auth, Subject, Topic, Question, Resource, Enrollment, Progress, Quiz, Analytics, Admin)"]
    end

    Mongo[("MongoDB 9.0 (Mongoose 8)\nrs0 Replica Set for ACID Transactions")]

    Browser --> Host
    Host -->|DEV: direct import / PROD: remoteEntry.js| Admin
    Host -->|DEV: direct import / PROD: remoteEntry.js| Student
    Host --> Shared
    Admin --> Shared
    Student --> Shared
    Shared -->|fetch credentials: include| GlobalMW
    GlobalMW --> REST
    GlobalMW --> GQL
    REST --> Services
    GQL --> Services
    Services --> Mongo
```

---

## 3. Component Responsibilities

### Frontend (`learnx-mfe/`)
1. **Host (`apps/host`, port `5000`)**:
   * Owns the root `<BrowserRouter>` in `apps/host/src/main.jsx`.
   * Serves public marketing landing sections (`Landing.jsx`), public course catalog search/filter (`SubjectExplorerSection.jsx`), and public course details (`PublicSubjectPage.jsx` at `/subjects/:subjectId`).
   * Lazily mounts `/admin/*` (`AdminRemote`) and `/student/*` (`StudentRemote`) via `apps/host/src/remotes.jsx`. In `vite dev` (`import.meta.env.DEV`), it imports the local JSX files directly; in production preview/builds, it loads federated modules `admin/AdminApp` (`http://localhost:5001/assets/remoteEntry.js`) and `student/StudentApp` (`http://localhost:5002/assets/remoteEntry.js`).
2. **Admin (`apps/admin`, port `5001`)**:
   * Exposes `./AdminApp` (`apps/admin/src/AdminApp.jsx`) and includes `standalone.jsx` for standalone execution.
   * Guarded by `useAdminAuth()` (`user?.role === 'ADMIN'`). Provides dashboard overview, Subject/Topic/Question/Resource CRUD, student roster/detail inspection, block/unblock revocation, and platform reports. Communicates exclusively over REST.
3. **Student (`apps/student`, port `5002`)**:
   * Exposes `./StudentApp` (`apps/student/src/StudentApp.jsx`) and includes `standalone.jsx`.
   * Wraps `StudentWorkspace` in Redux Toolkit `<Provider store={studentStore}>`.
   * Loads workspace read state (`subjects`, `enrollments`, `topics`, `questions`, `resources`, `progress`, `attempts`, `analytics`) via `graphqlService.getStudentWorkspace()` (`POST /api/graphql`), computes client-side `report` via `analyseProgress()`, and executes all mutations/writes (`enroll`, `completeResource`, `completeTopic`, `recordAttempt`) over REST.
4. **Shared (`packages/shared/src`)**:
   * Provides shared UI primitives (`Shell`, `Card`, `Modal`, `Badge`, `PageHeader`, `ProgressBar`, `RecordForm`, `Skeleton`, `StatCard`, `ApiErrorState`, `EmptyState`, `RoleAccessDenied`, `NotFoundPage`), hooks (`useAuth`, `useApiStatus`), `styles.css`, and HTTP service layer (`apiClient.js`, `graphqlService.js`, entity services, `learningPathService.js`).

### Backend (`learnx-api/`)
1. **Entry & App Factory**:
   * `src/server.js`: Connects MongoDB via `connectDatabase()`, conditionally seeds demo accounts (`adminSeeder.js`) and starter curriculum (`curriculumSeeder.js`), and binds `app.listen(env.PORT)`.
   * `src/app.js`: Synchronously constructs Express `app`, attaches global security/parsing middleware, mounts 10 REST module routers + 1 GraphQL router (`/api/graphql`), and appends `notFoundHandler` and `errorHandler`.
2. **Middleware Pipeline**:
   * Global: `helmet()` -> `cors(...)` -> `express.json({ limit: '100kb' })` -> `cookieParser()` -> `sanitizeRequest` -> `verifyAllowedOrigin`.
   * Route-level: `authLimiter` (auth routes), `requireAuth` (JWT + DB `tokenVersion` + `blocked` check), `requireRole(...)`, `requireEnrollmentFor(...)`, and Zod `validateBody` / `validateQuery` / `validateObjectIdParam`.
3. **Database & Transactions**:
   * Uses Mongoose 8 over MongoDB 9.0. Multi-document atomic operations (`deleteSubjectCascade`, `deleteTopicCascade`, `completeResource`, `completeTopic`, `submitQuizAttempt`) use `withTransaction(..., { required: true })`, requiring a MongoDB replica set (`rs0`) or `mongos` and failing with `503 Service Unavailable` on standalone MongoDB.

---

## 4. Environment Configuration & Build Commands

### Backend (`learnx-api/.env.example` & `src/config/env.js`)
Validated via Zod (`envSchema` in `src/config/env.js`):
* `NODE_ENV`: `'development' | 'test' | 'production'` (default `'development'`)
* `PORT`: `1..65535` (default `8080`)
* `MONGO_URI`: string (default `'mongodb://127.0.0.1:27017/learnx'`)
* `REQUIRE_TRANSACTIONS`: boolean/string coerced (default `false`)
* `JWT_SECRET`: string $\ge 16$ chars (throws in `production` if left at dev default)
* `JWT_EXPIRES_IN`: string (default `'7d'`)
* `COOKIE_NAME`: string (default `'learnx_token'`)
* `CORS_ALLOWED_ORIGINS`: comma-separated string (default `'http://localhost:5000,http://localhost:5001,http://localhost:5002'`)
* `SEED_DEMO_ACCOUNTS`: optional boolean/string (defaults to `true` when `NODE_ENV === 'development'`, else `false`)
* `DEMO_ADMIN_USERNAME` (`'admin'`), `DEMO_ADMIN_PASSWORD` (`'Admin@123'`), `DEMO_STUDENT_USERNAME` (`'student'`), `DEMO_STUDENT_PASSWORD` (`'Student@123'`)

### Frontend (`learnx-mfe/`)
* `VITE_API_BASE_URL`: optional override in `packages/shared/src/services/apiClient.js:10` (defaults to `'http://localhost:8080/api'`).

### Commands (`package.json` scripts)
* **Backend (`learnx-api/`)**: `npm run dev` (`node --watch src/server.js`), `npm start` (`node src/server.js`), `npm test` (`vitest run`), `npm run test:watch` (`vitest`).
* **Frontend (`learnx-mfe/`)**: `npm run dev` (concurrently starts `host:5000`, `admin:5001`, `student:5002`), `npm run build` (builds `admin`, `student`, `host` to `dist/`), `npm run preview:all`, `npm run test:run` (`vitest run`), `npm run test:e2e` (`playwright test`).

---

## 5. Legacy Project (`assig2/`) Assessment

`assig2/` contains the retired Java 21 / Spring Boot `4.1.1` / Spring Data JPA / MySQL + H2 monolith (`assig2/pom.xml`, `assig2/src/main/java/learnx/com/assig2/`).
* **Active relevance**: None at runtime (`learnx-mfe` talks exclusively to `learnx-api` on port `8080`).
* **Architectural improvements already made in `learnx-api` compared to `assig2`**:
  * Numeric `Long` IDs replaced with 24-char ObjectId strings.
  * Server-authoritative quiz grading (`correctAnswer` & `explanation` stripped from student question responses).
  * `Enrollment` and `LessonProgress` tracking with 60% quiz gate (`assig2` had no enrollment/lesson progress entities).
  * JWT HttpOnly cookie + live `tokenVersion` revocation instead of stateful Spring Security sessions.
* **Security note**: `assig2/src/main/resources/application.properties` contains a local plaintext database password and scratch `.txt` / `cookie*.txt` / `.class` / `.mv.db` artifacts sit in `assig2/`. Should not be migrated or deployed.

---

## 6. Documented Discrepancies Found in Existing Docs & UI

| Source | Stated Claim | Verified Reality |
| :--- | :--- | :--- |
| `API_DOCUMENTATION.md:22` | `GET /health` returns `{ status: "UP", mongodb, transactionsSupported }` | `health.routes.js:8-12` returns `{ status: 'ok', service: 'LearnX API', database: 'connected' \| 'disconnected' }` |
| `ARCHITECTURE.md:20` | `vite.shared-federation.js` shares `react`, `react-dom`, `react-router-dom`, and `lucide-react` | `vite.shared-federation.js:8-13` shares `react`, `react-dom`, `react-router-dom`, and `react-redux` (NOT `lucide-react`) |
| `README.md` & `learnx-mfe/README.md` | Describe `learnx-api` as REST-only and omit Redux Toolkit / GraphQL | `learnx-api` exposes `POST /api/graphql`; `learnx-mfe` uses Redux Toolkit (`studentDataSlice`) + `graphqlService.js` |
| `MIGRATION.md:40-41` | Lists `61/61` backend tests and `95/95` frontend tests | Actual repo has `67` backend tests (`11` files) and `103` frontend Vitest tests (`17` files) |
| `apps/host/src/components/Footer.jsx:126` | Footer displays `"Spring Boot REST API"` | Active backend is Node.js / Express (`learnx-api`), not Spring Boot |
| `apps/admin/src/pages/OverviewPage.jsx:87` | Copy states `"swapping in the real API later is a one-file change"` | Real Express/MongoDB API is already wired |
