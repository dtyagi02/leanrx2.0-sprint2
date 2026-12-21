# LearnX — Phase 1 Testing Guide

---

## 1. Test Suites in `learnx-api/`

| Suite | File(s) | Dependencies Required | Command (from repo root) |
| :--- | :--- | :--- | :--- |
| **Phase 1 PG Unit & Health Tests** | `tests/phase1.postgres-unit.test.js` | Standalone MongoDB (`127.0.0.1:27017`) | `npx --prefix learnx-api vitest run tests/phase1.postgres-unit.test.js` |
| **Phase 1 PG Live Integration Tests** | `tests/phase1.postgres-integration.test.js` | Running PostgreSQL (`learnx_test` on `PGHOST:PGPORT`) | `npx --prefix learnx-api vitest run tests/phase1.postgres-integration.test.js` |
| **Existing Auth, CORS & Seeder Tests** | `tests/phase1.auth-health.test.js`, `tests/phase1.seeder-utils.test.js` | Standalone MongoDB (`127.0.0.1:27017`) | `npx --prefix learnx-api vitest run tests/phase1.auth-health.test.js tests/phase1.seeder-utils.test.js` |
| **Existing GraphQL & Security Tests** | `tests/phase6.security.test.js`, `tests/phase7.graphql-workspace.test.js` | Local MongoDB binary (`rs0` ephemeral replica set) | `npx --prefix learnx-api vitest run tests/phase6.security.test.js tests/phase7.graphql-workspace.test.js` |
| **Complete Backend Suite** | `tests/*.test.js` | MongoDB + PostgreSQL (`learnx_test`) | `npm --prefix learnx-api test` |

---

## 2. What Phase 1 Tests Cover

### Unit Tests (`tests/phase1.postgres-unit.test.js`)
* **UUID Validation (`src/utils/uuid.js`)**: Valid RFC UUIDs, uppercase/lowercase, strict rejection of MongoDB ObjectIds (`isValidUuid(objectId) === false` and `isValidObjectId(uuid) === false`), empty/whitespace/null/undefined/malformed inputs, and `assertUuid` `400 ApiError`.
* **PostgreSQL Config & Isolation (`src/config/postgres.js`)**: Required env validation (`PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`), singleton `getPgPool()` reuse + `closePgPool()` draining, and refusal to run tests against `learnx` / `env.PGDATABASE`.
* **`withPgTransaction` (`src/utils/postgresTransaction.js`)**: `BEGIN` -> callback -> `COMMIT` + `release()`; callback throw -> `ROLLBACK` + `release()` + original error rethrown; `ROLLBACK` failure -> preserves original error (`rollbackError` attached) + still releases client; invalid callback rejection.
* **Health & Readiness Endpoints (`GET /api/health`, `GET /api/health/ready`)**: Preserves `/api/health` contract (`200`), returns `200 ready` when `SELECT 1` succeeds, and returns `503 not_ready` safely when PostgreSQL is unavailable without leaking credentials.

### Live Integration Tests (`tests/phase1.postgres-integration.test.js`)
* Targets `learnx_test` strictly (`buildTestPostgresPoolConfig()`).
* Verifies `SELECT 1`, `checkPostgresReadiness`, `node-pg-migrate` `up` / `status` / `down` / `up` on `0001_initial_infrastructure.sql` (including `gen_random_uuid()`), real transaction `COMMIT` and `ROLLBACK` with client release, and unreachable port (`59999`) readiness failure handling.
* **Failure Behavior**: If `PGPASSWORD` is missing or PostgreSQL at `PGHOST:PGPORT` (`learnx_test`) is unreachable or rejects authentication, `beforeAll` throws an explicit configuration/connection error (for both local PostgreSQL service and Docker Compose setups) instead of silently skipping or passing.

---

## 3. Running Tests When PostgreSQL Is Running

1. Start Docker Desktop, ensure `PGPASSWORD` is set in `learnx-api/.env`, and start Postgres:
   ```powershell
   docker compose --env-file learnx-api/.env up -d postgres
   ```
2. Run migrations on `learnx` and `learnx_test`:
   ```powershell
   npm --prefix learnx-api run db:migrate
   npm --prefix learnx-api run db:migrate -- --test
   ```
3. Run the complete backend suite:
   ```powershell
   npm --prefix learnx-api test
   ```
