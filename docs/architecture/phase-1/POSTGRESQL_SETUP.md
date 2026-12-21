# LearnX — PostgreSQL Local Setup Guide (Phase 1)

---

## 1. Environment Variables (`learnx-api/.env`)

Copy `learnx-api/.env.example` to `learnx-api/.env` and configure a local `PGPASSWORD` before starting PostgreSQL:

```env
PGHOST=localhost
PGPORT=5432
PGDATABASE=learnx
PG_TEST_DATABASE=learnx_test
PGUSER=postgres
PGPASSWORD=<your-local-postgres-password>
PGPOOL_MAX=10
PG_IDLE_TIMEOUT_MS=30000
PG_CONNECTION_TIMEOUT_MS=5000
```

* **Development database**: `learnx` (`PGDATABASE`)
* **Test database**: `learnx_test` (`PG_TEST_DATABASE`)
* Never commit `learnx-api/.env` or real credentials (`.env` is gitignored).

---

## 2. Option A: Docker Compose Setup (Preferred — PostgreSQL Only)

The repository root includes `docker-compose.yml` running **only** `postgres:16-alpine` (frontend and backend remain host-native):
* Persistent Docker volume: `learnx_pgdata`
* Initialization SQL (`learnx-api/src/database/scripts/init-databases.sql`): automatically creates `learnx_test` alongside `learnx` on fresh volume initialization.
* Built-in container healthcheck (`pg_isready`).

### Starting PostgreSQL with Docker Desktop
1. Ensure **Docker Desktop** is running on Windows (and `PGPASSWORD` is set in `learnx-api/.env`).
2. From the repository root:
   ```powershell
   docker compose --env-file learnx-api/.env up -d postgres
   docker compose --env-file learnx-api/.env ps
   ```
3. Verify connectivity:
   ```powershell
   docker exec -it learnx-postgres pg_isready -U postgres -d learnx
   ```
4. If `learnx_test` was not created (e.g., pre-existing volume):
   ```powershell
   docker exec -it learnx-postgres psql -U postgres -d postgres -c "CREATE DATABASE learnx_test;"
   ```

---

## 3. Option B: Local Native PostgreSQL Setup

If using an existing local PostgreSQL 15/16+ installation instead of Docker:
1. Create the `learnx` and `learnx_test` databases:
   ```sql
   CREATE DATABASE learnx;
   CREATE DATABASE learnx_test;
   ```
2. Set matching `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, `PGDATABASE=learnx`, and `PG_TEST_DATABASE=learnx_test` in `learnx-api/.env`.

---

## 4. Development vs. Test Database Isolation

* `buildTestPostgresPoolConfig()` (`learnx-api/src/config/postgres.js`) always reads `env.PG_TEST_DATABASE` (`learnx_test`) and calls `assertTestDatabaseName()`.
* If `PG_TEST_DATABASE` is missing, `'learnx'`, or equal to `PGDATABASE`, the test runner throws immediately (`Refusing to run PostgreSQL tests against development database`) before issuing any query.
* Migration commands also separate targets: `npm run db:migrate` targets `PGDATABASE` (`learnx`), while passing `-- --test` targets `PG_TEST_DATABASE` (`learnx_test`).

---

## 5. Graceful Shutdown & MongoDB Coexistence

* `learnx-api/src/server.js` continues starting when PostgreSQL is offline so all MongoDB-backed REST and GraphQL routes remain operational.
* Check readiness via `GET http://localhost:8080/api/health/ready` (`200` when both MongoDB & PostgreSQL are connected; `503` when either is unavailable).
* On `SIGINT` / `SIGTERM`, `server.js` drains both Mongoose (`disconnectDatabase()`) and `pg.Pool` (`closePgPool()`).
