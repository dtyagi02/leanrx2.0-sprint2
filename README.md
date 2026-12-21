# LearnX LMS

LearnX is an EdTech Learning Management System structured as three federated React micro-frontends (**Host**, **Admin**, and **Student**) backed by a Node.js, Express.js, Apollo Server, and PostgreSQL modular monolith API (`learnx-api`).

> **Note:** The legacy Spring Boot backend in `assig2/` is preserved solely as a historical reference and is no longer required at runtime.

---

## Technology Stack

- **Frontend (`learnx-mfe/`)**: React 19, JavaScript (ES6+), Vite 7, React Router 7, `@originjs/vite-plugin-federation`, Lucide icons, Radix UI Dialog & Tabs
- **Backend (`learnx-api/`)**: Node.js 24+, Express.js 4, Apollo Server 5, PostgreSQL (`pg`) + `node-pg-migrate`, Zod validation, `bcryptjs`, `jsonwebtoken`, `cookie-parser`, `helmet`, `cors`, `express-rate-limit`
- **Testing**: Vitest (`learnx-api` & `learnx-mfe`), Supertest, React Testing Library, Playwright (Chrome E2E)

---

## Architecture Overview

| Component | Path | Port | Responsibility |
| :--- | :--- | :--- | :--- |
| Host MFE | `learnx-mfe/apps/host` | `5000` | Public landing page, course catalog/search, public course details (`/subjects/:subjectId`), and Module Federation shell loading `/admin/*` and `/student/*` |
| Admin MFE | `learnx-mfe/apps/admin` | `5001` | Admin dashboard overview, Subject/Topic/Question/Resource CRUD, student roster & detail inspection, block/unblock controls, and platform reports |
| Student MFE | `learnx-mfe/apps/student` | `5002` | Student registration/login, subject enrollment, topic/resource progress completion, server-graded topic & subject quizzes, quiz history, adaptive learning path, and personal analytics |
| REST API | `learnx-api/` | `8080` | Authentication/RBAC, curriculum CRUD & search, enrollment gating, atomic progress & quiz grading, analytics, and admin oversight |
| Legacy Reference | `assig2/` | `—` | Original Java 21 / Spring Boot reference (retired from runtime) |

---

## Prerequisites

- **Node.js** v20+ (verified on `v24.19.0` with npm `11.17.0`)
- **PostgreSQL** (`16+` via local service or `docker-compose.yml`)
- **Google Chrome** (used by Playwright E2E tests via `channel: 'chrome'`)

---

## Installation

Install dependencies for both active projects:

```powershell
cd learnx-api
npm install

cd ..\learnx-mfe
npm install
```

---

## Environment Configuration (`learnx-api/.env`)

Copy `learnx-api/.env.example` to `learnx-api/.env`:

```powershell
cd learnx-api
Copy-Item .env.example .env
```

Default `.env` values:

```env
NODE_ENV=development
PORT=8080
PGHOST=localhost
PGPORT=5432
PGDATABASE=learnx
PG_TEST_DATABASE=learnx_test
PGUSER=postgres
PGPASSWORD=
PGPOOL_MAX=10
PG_IDLE_TIMEOUT_MS=30000
PG_CONNECTION_TIMEOUT_MS=5000
JWT_SECRET=dev-learnx-jwt-secret-change-in-production-32chars
JWT_EXPIRES_IN=7d
COOKIE_NAME=learnx_token
CORS_ALLOWED_ORIGINS=http://localhost:5000,http://localhost:5001,http://localhost:5002
SEED_DEMO_ACCOUNTS=true
DEMO_ADMIN_USERNAME=admin
DEMO_ADMIN_PASSWORD=Admin@123
DEMO_STUDENT_USERNAME=student
DEMO_STUDENT_PASSWORD=Student@123
```

Optional frontend API override (`learnx-mfe/`):
- Set `VITE_API_BASE_URL` if running `learnx-api` on a non-default origin (defaults to `http://localhost:8080/api`).

---

## PostgreSQL Setup & Migrations

LearnX uses PostgreSQL (`pg` + `node-pg-migrate`) as its sole runtime database (`learnx` for development, `learnx_test` for automated tests). See [POSTGRESQL_SETUP.md](file:///C:/Users/DevanshTyagi/OneDrive%20-%20Academian%20India%20Private%20Limited/Desktop/learnXassig2/docs/architecture/phase-1/POSTGRESQL_SETUP.md) for local service / `docker-compose.yml` startup and apply pending migrations before starting the API:

```powershell
cd learnx-api
npm run db:migrate
npm run db:migrate:status
```

---

## Startup Instructions

### 1. Start the Node.js Backend (`learnx-api`)

```powershell
cd learnx-api
npm run dev
```

Verify health at `http://localhost:8080/api/health`. When `NODE_ENV=development` or `SEED_DEMO_ACCOUNTS=true`, starter curriculum and missing demo accounts (`admin`/`Admin@123` and `student`/`Student@123`) are seeded idempotently without overwriting existing passwords.

### 2. Start the Frontend (`learnx-mfe`)

**Development mode (Vite HMR):**
```powershell
cd learnx-mfe
npm run dev
```

**Production Module Federation mode (`remoteEntry.js` loaded over HTTP):**
```powershell
cd learnx-mfe
npm run build
npm run preview:all
```

Open `http://localhost:5000` in your browser.

---

## Running Tests

```powershell
# Backend integration, transaction, & security suite
cd learnx-api
npm test

# Frontend unit & component tests
cd ..\learnx-mfe
npm run test:run

# Frontend production builds
npm run build

# Real-browser Playwright E2E suite (runs against built preview bundles & isolated learnx_test PostgreSQL database)
npm run test:e2e
```

See [TESTING.md](file:///C:/Users/DevanshTyagi/OneDrive%20-%20Academian%20India%20Private%20Limited/Desktop/learnXassig2/TESTING.md) for detailed test architecture and coverage.
