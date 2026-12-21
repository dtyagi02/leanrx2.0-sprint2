# LearnX — Phase 1 Implementation Summary (PostgreSQL Infrastructure)

> **Scope**: Phase 1 introduces **PostgreSQL infrastructure only** alongside the existing operational MongoDB/Mongoose backend. No business domains (`users`, `subjects`, `topics`, `questions`, `resources`, `enrollments`, `progress`, `quiz_attempts`), REST endpoints, or GraphQL schemas/resolvers were migrated or modified.

---

## 1. Architecture Introduced

```mermaid
flowchart LR
    API["learnx-api (Express 4)"]
    Health["/api/health (unchanged)\n/api/health/ready (Mongo + PG)"]
    Mongo[("MongoDB 9.0 (Mongoose)\nAll Active Domain Operations")]
    PGPool["pg.Pool Singleton\nsrc/config/postgres.js"]
    Tx["withPgTransaction\nsrc/utils/postgresTransaction.js"]
    Mig["node-pg-migrate Runner\nsrc/database/migrations/"]
    PG[("PostgreSQL 16\nlearnx (dev) / learnx_test (test)")]

    API --> Health
    API --> Mongo
    Health --> PGPool
    Tx --> PGPool
    PGPool --> PG
    Mig --> PG
```

---

## 2. Implemented Components

### A. Environment & PostgreSQL Connection Pool (`src/config/env.js`, `src/config/postgres.js`)
* Added Zod-validated PostgreSQL configuration variables to `env.js`: `PGHOST`, `PGPORT`, `PGDATABASE`, `PG_TEST_DATABASE`, `PGUSER`, `PGPASSWORD`, `PGPOOL_MAX`, `PG_IDLE_TIMEOUT_MS`, and `PG_CONNECTION_TIMEOUT_MS`.
* `buildPostgresPoolConfig()` validates required connection settings (`host`, `port`, `database`, `user`, pool size, timeouts) without logging passwords or secrets.
* `getPgPool()` lazily creates and reuses a single shared `pg.Pool` instance, attaching a safe `pool.on('error', ...)` handler that logs only `err.message`.
* `closePgPool()` drains and closes the shared pool cleanly; invoked alongside MongoDB `disconnectDatabase()` during `SIGINT`/`SIGTERM` shutdown in `src/server.js`.
* `assertTestDatabaseName()` and `buildTestPostgresPoolConfig()` enforce that PostgreSQL integration tests target `learnx_test` (`env.PG_TEST_DATABASE`) and throw immediately if pointed at `learnx` / `env.PGDATABASE`.

### B. SQL Migration Infrastructure (`node-pg-migrate`)
* `src/database/migrations/0001_initial_infrastructure.sql`: Minimal reversible baseline infrastructure migration enabling `pgcrypto` (`CREATE EXTENSION IF NOT EXISTS pgcrypto;` / `DROP EXTENSION IF EXISTS pgcrypto;`) with **zero business or placeholder tables**.
* `src/database/scripts/migrate.js`: Programmatic `node-pg-migrate` runner using `buildPostgresPoolConfig()` (or `buildTestPostgresPoolConfig()` when `--test` is passed) supporting `up`, `down`, and `status`.
* NPM scripts in `learnx-api/package.json`: `db:migrate`, `db:migrate:down`, `db:migrate:status`, `db:migrate:create`.

### C. Transaction Helper (`src/utils/postgresTransaction.js`)
* `withPgTransaction(work, { pool })`:
  1. Acquires a `pg.PoolClient` via `pool.connect()`.
  2. Executes `BEGIN`.
  3. Runs `await work(client)` and executes `COMMIT` on success.
  4. Executes `ROLLBACK` on any thrown error, attaches any secondary rollback error to `err.rollbackError`, and rethrows the **original error**.
  5. Always calls `client.release()` in `finally` to prevent connection leaks.

### D. Separate UUID Validation Utility (`src/utils/uuid.js`)
* Provides `isValidUuid(value)` and `assertUuid(value, label)` returning `400 ApiError` (`Invalid <label>: must be a valid UUID`).
* Intentionally isolated from `src/utils/objectId.js` (`isValidObjectId` / `assertObjectId`): UUIDs are rejected by `isValidObjectId` and MongoDB ObjectIds are rejected by `isValidUuid`.

### E. Health & Readiness Endpoints (`src/modules/health/health.routes.js`)
* **`GET /api/health` (Unchanged)**: Preserves exact existing contract `{ status: 'ok', service: 'LearnX API', database: 'connected' | 'disconnected' }` (`200`), keeping MongoDB liveness and existing test expectations intact.
* **`GET /api/health/ready` (New)**: Runs `SELECT 1` via `checkPostgresReadiness()` alongside MongoDB connection state and returns:
  * `200` `{ status: 'ready', service: 'LearnX API', databases: { mongodb: 'connected', postgres: 'connected' } }` when both are reachable.
  * `503` `{ status: 'not_ready', service: 'LearnX API', databases: { mongodb, postgres } }` when either is unavailable—without crashing the server or exposing credentials.

### F. Coexistence with MongoDB & Startup Behavior (`src/server.js`)
* During Phase 1, `server.js` probes PostgreSQL readiness softly (`await checkPostgresReadiness()`) and logs status without failing startup if PostgreSQL is offline. All MongoDB REST routes and `POST /api/graphql` (`studentWorkspace`) continue working identically.

---

## 3. CORS Baseline Fix Completed in Phase 1
* Fixed the multiline unquoted `CORS_ALLOWED_ORIGINS` entry and removed the duplicate `REQUIRE_TRANSACTIONS=false` line in `learnx-api/.env`.
* Updated `buildTestApp()` in `learnx-api/tests/phase1.auth-health.test.js` to explicitly pass `allowedOrigins: ['http://localhost:5000', 'http://localhost:5001', 'http://localhost:5002']` so the CSRF origin test does not depend on developer `.env` configuration. `csrfOriginMiddleware.js` required no changes.

---

## 4. Known Limitations in Current Environment
* **Docker Desktop / Local PostgreSQL Daemon**: Docker CLI (`29.8.2`) and Compose (`v5.6.0`) are installed, but the Docker Desktop Linux engine (`dockerDesktopLinuxEngine`) was not running and no local PostgreSQL service (`psql` / Windows PostgreSQL server) was installed on this host. Consequently, live PostgreSQL container startup, `node-pg-migrate` live execution, and `tests/phase1.postgres-integration.test.js` are ready in code but currently **blocked** until Docker Desktop or local PostgreSQL is started.
