# LearnX — Phase 0 Final Report & Migration Assessment

---

## 1. Executive Summary

LearnX is an operational modular monolith LMS built with **Node.js + Express 4 + Mongoose/MongoDB + Apollo Server (`learnx-api`)** and a **React 19 + Vite 7 Module Federation frontend (`learnx-mfe`: Host, Admin, Student)**. The retired Java/Spring Boot project (`assig2/`) remains on disk solely as historical reference and is completely decoupled from runtime execution.

Following selective GraphQL integration, `StudentApp` loads its workspace (`subjects`, `enrollments`, `topics`, `questions`, `resources`, `progress`, `attempts`, `analytics`) via a single read-only `POST /api/graphql` (`studentWorkspace`) query backed by Redux Toolkit (`studentDataSlice.js`), while all authentication, curriculum CRUD, enrollment, progress mutations, quiz submission, analytics fallback, and admin operations remain on REST.

This report captures the verified existing architecture, **approved final architectural decisions**, **CORS test failure root-cause investigation**, and the **revised domain-by-domain migration roadmap** starting with an infrastructure-only Phase 1.

---

## 2. Existing Architecture

```mermaid
flowchart LR
    subgraph Current["Current Architecture (Verified)"]
        FE1["learnx-mfe (Host :5000 / Admin :5001 / Student :5002)\nRedux Toolkit + fetch apiClient + graphqlService"]
        BE1["learnx-api :8080 (Express 4 Modular Monolith)\nREST Routers + POST /api/graphql (Apollo v5)\nDomain Services + Mongoose Models"]
        DB1[("MongoDB 9.0\n8 Collections + rs0 Replica Set")]
        FE1 --> BE1 --> DB1
    end

    subgraph Target["Target Architecture (Gradual Domain-by-Domain Cutover)"]
        FE2["learnx-mfe (Host / Admin / Student)\nApollo Client (server cache) +\nRedux/Local State (client UI & quiz timer)"]
        BE2["learnx-api (Express Modular Monolith)\nREST /api/auth/* + Apollo Server (Queries & Mutations)\nZod Validation + Domain Services + Repository Pattern (pg)"]
        DB2[("PostgreSQL (Sole Source of Truth)\nUUID PKs + Foreign Keys + node-pg-migrate + PL/pgSQL")]
        FE2 --> BE2 --> DB2
    end

    Current -.->|"Incremental Single-Domain Cutover (No Uncontrolled Dual Writes)"| Target
```

* **Verified Active Runtime**:
  * `learnx-mfe` runs React 19, Vite 7, React Router 7, `@originjs/vite-plugin-federation`, Redux Toolkit (`studentStore`), and `fetch`-based `apiClient.js` / `graphqlService.js` (no Apollo Client installed yet).
  * `learnx-api` runs Express 4 (`^4.21.2`), Mongoose 8 (`^8.10.0`), Zod (`^4.6.7`), `bcryptjs`, `jsonwebtoken` (`learnx_token` HttpOnly cookie), `@apollo/server` v5 (`^5.5.4`), and `@as-integrations/express4` (`^1.1.2`).
  * Multi-document ACID transactions (`deleteSubjectCascade`, `deleteTopicCascade`, `completeResource`, `completeTopic`, `submitQuizAttempt`) use MongoDB replica-set sessions via `withTransaction()`.

---

## 3. Final Architecture Decisions — Approved

The following architectural decisions are final and govern all subsequent migration phases:

1. **Backend Stack & Structure**:
   * Continue using **Node.js + Express.js + Apollo Server**.
   * Do **not** rewrite the backend in Java/Spring Boot (`assig2/` remains retired reference only).
   * Maintain a **modular monolith** architecture organized by feature/domain (`src/modules/<domain>`).
2. **Database Migration Strategy**:
   * **PostgreSQL** will become the sole source of truth through a **gradual, domain-by-domain migration**.
   * **MongoDB** remains operational temporarily only for domains not yet migrated.
   * Migrate **one domain at a time**; once a domain is migrated and verified, PostgreSQL becomes its sole source of truth.
   * **Avoid uncontrolled dual writes** between MongoDB and PostgreSQL.
3. **ID Strategy (Strict Separation)**:
   * New PostgreSQL entities use **UUID primary keys**.
   * Existing MongoDB entities **retain MongoDB ObjectIds** during migration.
   * Do **not** force a universal ID format across both databases.
   * Maintain **separate validation utilities** for MongoDB ObjectIds (`src/utils/objectId.js`) and PostgreSQL UUIDs (new dedicated UUID validator in Phase 1).
   * Do **not** introduce a generic validator that accepts either ObjectId or UUID blindly without knowing which database/entity owns the identifier.
4. **PostgreSQL Access & Repository Pattern**:
   * Use the **`pg`** package with **parameterized SQL queries**.
   * Use the **Repository Pattern** for PostgreSQL data access: SQL queries live strictly inside `*.repository.js` files, never inside GraphQL resolvers or domain services.
   * **Services** own business logic; **Resolvers** own GraphQL request/response orchestration.
   * *(Boundary)*: Business repositories are introduced starting in **Phase 2** when the first business domain (`users`/identity) migrates—not as empty abstractions in Phase 1.
5. **Database Migrations & Transactions**:
   * Use **`node-pg-migrate`** for version-controlled SQL schema migrations (never modify schemas manually).
   * Introduce a reusable PostgreSQL transaction helper (`withPgTransaction` or equivalent).
6. **Topic Prerequisites**:
   * Represent topic prerequisites using a **normalized relational table** (`topic_prerequisites`) referencing both the topic and its prerequisite topic via foreign keys.
   * Avoid storing multiple prerequisite IDs in a single column or JSON field.
7. **Authentication Continuity**:
   * Retain existing **`/api/auth/*` REST endpoints** initially; do not unnecessarily migrate authentication to GraphQL in early phases.
   * Preserve existing JWT `learnx_token` HttpOnly cookie behavior, `tokenVersion` revocation, `blocked` account rejection, CSRF origin checks, and RBAC rules throughout migration.
8. **Community Features (Deferred New Product Scope)**:
   * **Discussion posts**, **comments**, **likes**, and **following other learners** are **new product features** (not existing features to migrate—none exist in the current codebase).
   * Implement them **after** the core learning and identity migration to PostgreSQL is stable.

---

## 4. Major Architectural Gaps & Known Issues

1. **Direct Mongoose Coupling in Services**: Services currently call Mongoose models and `session.withTransaction` directly with no Repository Pattern boundary yet (to be introduced per migrated domain starting Phase 2).
2. **Cross-Resolver Redundancy in `studentWorkspace`**: `topics`, `questions`, and `resources` share `context.loaders.getEnrolledSubjectIds()`, but a full `studentWorkspace` query still triggers 4 `Enrollment.find` queries across `enrollments`, `progress`, `analytics`, and the loader, plus overlapping `Subject`/`Topic`/`Resource` queries.
3. **Client vs. Server Mastery Duplication**: Backend `analytics.service.js` and frontend `learningPathService.analyseProgress()` compute overlapping mastery/recommendation outputs (`SimpleLearningPathPage.jsx` uses client `report.topics` rather than `analytics`).
4. **Embedded / Unconstrained MongoDB References**:
   * `LessonProgress.completedResourceIds[]` is an unconstrained ObjectId array requiring JS filtering of deleted resources.
   * `QuizAttempt.topicScores[]` & `questionResults[]` rely on `deleteTopicCascade` leaving snapshots intact when topics/questions are deleted.
   * `Topic.prerequisites` is free text matched by name or ID in JS.
5. **Frontend Boundary & Cleanup Gaps**:
   * Admin `StudentAttemptDetailsPage.jsx` imports `QuizAnswerReview.jsx` directly from `apps/student/src/` instead of `@shared`.
   * `@reduxjs/toolkit`, `framer-motion`, and `lucide-react` are missing from `vite.shared-federation.js` (`ARCHITECTURE.md` also inaccurately lists `lucide-react` as shared).
   * Admin `SubjectDetailPage`, `QuestionsPage`, and `ResourcesPage` lack delete confirmation dialogs (and `QuestionsPage`/`ResourcesPage` lack `try/catch` around `remove`).
   * Unused files/CSS exist (`mock/students.js`, `data/models.js`, `SettingsPage.jsx`, dead adaptive path CSS in `styles.css`, empty root `package-lock.json`).
6. **Documentation Drift**: Root `README.md`, `learnx-mfe/README.md`, `MIGRATION.md`, `API_DOCUMENTATION.md`, `ARCHITECTURE.md`, `Footer.jsx` (`"Spring Boot REST API"`), and `OverviewPage.jsx` have outdated claims noted in `CURRENT_ARCHITECTURE_AUDIT.md`.
7. **Zero Container / CI Configuration**: No `Dockerfile`, `docker-compose`, or CI workflows exist.

---

## 5. CORS Investigation Findings (`tests/phase1.auth-health.test.js:253`)

### Observed Failure
* **Test**: `tests/phase1.auth-health.test.js` (`"blocks cross-origin state-changing cookie requests from untrusted origins"`, line 253).
* **Expected**: HTTP `204` for `POST /api/auth/logout` with cookie + `Origin: http://localhost:5002`.
* **Actual**: HTTP `403` (`Cross-origin request blocked`).

### Verified Evidence & Root-Cause Analysis
1. **Local `.env` Configuration (`learnx-api/.env`)**: `CORS_ALLOWED_ORIGINS` is written across **three unquoted lines**:
   ```env
   CORS_ALLOWED_ORIGINS=http://localhost:5000,
                        http://localhost:5001,
                        http://localhost:5002
   ```
   *(Note: `.env` also contains duplicate `REQUIRE_TRANSACTIONS` lines—`true` then `false`.)*
2. **Environment-Loading Effect (`src/config/env.js` + `dotenv@^16.4.7`)**:
   * `env.js:4` invokes `dotenv.config({ quiet: true })` using `process.cwd()`.
   * When running inside `learnx-api/` (`npm test`), `dotenv` reads `learnx-api/.env` and stops reading unquoted `CORS_ALLOWED_ORIGINS` at the first newline, yielding `"http://localhost:5000,"` (ignoring the indented `5001` and `5002` lines).
   * `loadEnv()` (`env.js:57-59`) parses that into `env.allowedOrigins = ["http://localhost:5000"]`. *(Verified directly with Node when `cwd=learnx-api`: `["http://localhost:5000"]`, whereas from repo root without `.env` it falls back to `["http://localhost:5000","http://localhost:5001","http://localhost:5002"]`.)*
3. **Why `phase1.auth-health.test.js` Hit It**:
   * Unlike `phase6.security.test.js:43` and `phase7.graphql-workspace.test.js:194`, which explicitly pass `allowedOrigins: [TEST_ORIGIN]` to `createApp(...)`, `phase1.auth-health.test.js:12-31` calls `buildTestApp()` -> `createApp()` with **no `allowedOrigins` override**, inheriting `env.allowedOrigins` (`["http://localhost:5000"]`).
4. **Correctness Assessment**:
   * **Test expectation is correct**: `http://localhost:5000`, `http://localhost:5001`, and `http://localhost:5002` are all intended local MFE origins per `.env.example:16` and `env.js:28`.
   * **Middleware behavior is correct**: `verifyAllowedOrigin` (`src/middleware/csrfOriginMiddleware.js:12-27`) accurately blocks `POST /api/auth/logout` with a cookie when the `Origin` (`http://localhost:5002`) is absent from `allowedSet`. Note that this local `.env` bug would also block standalone Student (`:5002`) and Admin (`:5001`) MFE cookie mutations in local dev when running from `learnx-api/`.
   * **Classification**: **Both** a primary local `.env` formatting defect AND a secondary test-isolation / `cwd`-dependent `dotenv` fragility.
5. **Recommended Correction (Not Applied in Phase 0)**:
   * Collapse `CORS_ALLOWED_ORIGINS` in `learnx-api/.env` onto a single line: `CORS_ALLOWED_ORIGINS=http://localhost:5000,http://localhost:5001,http://localhost:5002` (and remove duplicate `REQUIRE_TRANSACTIONS` lines).
   * Pass explicit `allowedOrigins` in `tests/phase1.auth-health.test.js` `buildTestApp()` so the suite is deterministic regardless of local `.env`.
   * Optionally resolve `.env` relative to `learnx-api/` (`import.meta.url`) in `src/config/env.js`.

---

## 6. Revised Migration Roadmap

```mermaid
flowchart TD
    P1["Phase 1: PostgreSQL Infrastructure Only\n(pg pool, env config, node-pg-migrate, baseline infra migration,\nwithPgTransaction, PG health check, UUID validator, isolated PG test setup, docs)"]
    P2["Phase 2: Identity & Auth Domain\n(Introduce Repository Pattern + user.repository.js, migrate users to PostgreSQL,\nkeep /api/auth/* REST endpoints, cookies & security intact)"]
    P3["Phase 3: Curriculum Domain\n(subjects, topics, normalized topic_prerequisites, questions, resources via repositories)"]
    P4["Phase 4: Enrollments & Learning Progress\n(enrollments, lesson_progress, lesson_resource_completions + PL/pgSQL atomic progress)"]
    P5["Phase 5: Quizzes, Grading, Analytics & Admin Reports\n(quiz_attempts + child snapshot tables, SQL analytics/reports)"]
    P6["Phase 6: GraphQL Expansion & Apollo Client Migration\n(Expand GraphQL queries/mutations; introduce Apollo Client selectively for server state)"]
    P7["Phase 7: Deferred New Community & Audit Features\n(community_posts, community_comments, post_likes, user_follows, admin_audit_logs)"]

    P1 --> P2 --> P3 --> P4 --> P5 --> P6 --> P7
```

### Phase 1 Scope — PostgreSQL Infrastructure Only (Corrected)
**Included in Phase 1**:
1. PostgreSQL connection pool using `pg`.
2. Environment-based PostgreSQL configuration (`env.js` + `.env.example`).
3. Version-controlled SQL migration setup using `node-pg-migrate`.
4. Initial infrastructure-level migration support (e.g., baseline extensions like `pgcrypto` / migration tracking verification — no domain tables).
5. Reusable PostgreSQL transaction helper (`withPgTransaction` or equivalent).
6. PostgreSQL health-check support (integrated cleanly with `/api/health` without breaking MongoDB health semantics).
7. Separate UUID validation utility (`src/utils/uuid.js` or equivalent — kept strictly distinct from `src/utils/objectId.js`).
8. Isolated PostgreSQL integration-test setup (testing pool, migrations, transaction commit/rollback, UUID validator, and health check).
9. Documentation for running and testing PostgreSQL locally.
10. Verification that all existing MongoDB REST and GraphQL functionality remains unaffected.

**Strict Phase 1 Boundaries (Explicitly Excluded)**:
* **Do NOT** migrate `users` or authentication.
* **Do NOT** create empty business repositories (Repository Pattern begins in Phase 2 with the first domain).
* **Do NOT** migrate subjects, topics, questions, resources, enrollments, progress, or quiz attempts.
* **Do NOT** introduce Apollo Client or modify existing `studentWorkspace` GraphQL behavior.
* **Do NOT** remove MongoDB or introduce Redis, Kafka, or microservices.

### Phase 2 Scope — Identity & Authentication Domain (First Domain Cutover)
* Introduce the **Repository Pattern** (`user.repository.js` with parameterized `pg` SQL queries inside repository files only).
* Create `users` table via `node-pg-migrate` SQL migration (`UUID` PK, case-insensitive unique `username`, `bcryptjs` `password_hash`, `role`, `blocked`, `token_version`, timestamps) and migrate `users` data with `users` solely backed by PostgreSQL once verified.
* Retain `/api/auth/register`, `/api/auth/login`, `/api/auth/me`, `/api/auth/logout` REST endpoints, `learnx_token` HttpOnly cookie, `tokenVersion` revocation, and `requireAuth` / `requireRole` contracts intact.

### Deferred Features (Post Core Migration)
* Community posts, comments, likes (`post_likes`), learner follows (`user_follows`), and `admin_audit_logs` (Phase 7, after identity + core LMS migration is stable).

---

## 7. Migration Risks Summary

| Risk | Impact | Mitigation |
| :--- | :--- | :--- |
| **Historical `QuizAttempt` Snapshots Referencing Deleted Topics/Questions** | Migration fails or deletes attempt history | Nullable FKs (`ON DELETE SET NULL`) + `original_topic_id`/`original_question_id` on child score/result tables. |
| **Stale `completedResourceIds` in `LessonProgress`** | `lesson_resource_completions` FK failure | Pre-filter orphaned resource IDs against `resources` during ETL and log removals. |
| **Mixing ObjectId and UUID Validators** | False positives/negatives or security bypasses | Keep `objectId.js` (Mongo domains) and `uuid.js` (PostgreSQL domains) strictly separate per entity/database. |
| **Uncontrolled Dual Writes** | Split-brain state between Mongo & Postgres | Migrate one domain at a time with clean cutover; PostgreSQL is sole source of truth once verified. |
| **Quiz Answer-Key Exposure (`correctAnswer` / `explanation`)** | Students inspect answers before grading | Enforce explicit column selection in SQL repositories and omit from student GraphQL types. |
| **Apollo Client vs. Redux Cache Overlap (Phase 6)** | Duplicate fetches or broken quiz timer | Migrate server-owned cache to Apollo Client gradually; keep quiz timer, answers, and local UI state client-owned. |

---

## 8. Explicit Phase 1 Prerequisites

1. Local PostgreSQL instance available (version, port, and test database confirmed by user) for `pg`, `node-pg-migrate`, and Phase 1 integration tests.
2. Approval of this revised Phase 0 report and Phase 1 infrastructure-only scope.
3. Separate tracking decision on whether to fix the local `learnx-api/.env` `CORS_ALLOWED_ORIGINS` formatting and harden `tests/phase1.auth-health.test.js` before or alongside Phase 1.
