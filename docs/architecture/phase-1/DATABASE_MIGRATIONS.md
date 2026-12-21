# LearnX — PostgreSQL Migrations Guide (Phase 1)

LearnX uses **`node-pg-migrate`** (`^9.0.1`) with version-controlled SQL migration files stored in:
`learnx-api/src/database/migrations/`

Migration tracking metadata is stored in PostgreSQL table `public.pgmigrations`.

---

## 1. Migration Commands

Run from `learnx-api/`:

| Purpose | Development (`learnx`) | Isolated Test (`learnx_test`) |
| :--- | :--- | :--- |
| Apply pending migrations | `npm run db:migrate` | `npm run db:migrate -- --test` |
| Roll back last migration | `npm run db:migrate:down` | `npm run db:migrate:down -- --test` |
| View applied & pending migrations | `npm run db:migrate:status` | `npm run db:migrate:status -- --test` |
| Create a new SQL migration file | `npm run db:migrate:create -- <migration_name>` | — |

*(Never run destructive reset/drop operations against a developer database.)*

---

## 2. Migration Runner Architecture

`learnx-api/src/database/scripts/migrate.js` wraps `node-pg-migrate`'s `runner()` API:
* Loads connection parameters from `buildPostgresPoolConfig()` (`PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, `PGPASSWORD`), or `buildTestPostgresPoolConfig()` (`PG_TEST_DATABASE`) when `--test` is passed.
* Enforces `checkOrder: true` and `singleTransaction: true` so every migration run is atomic.
* Uses `node-pg-migrate`'s `-- Up Migration` and `-- Down Migration` SQL sections inside `.sql` files so every schema change is explicitly reversible.

---

## 3. Existing Phase 1 Migrations

### `0001_initial_infrastructure.sql`
* **Up Migration**: `CREATE EXTENSION IF NOT EXISTS pgcrypto;` (enables server-side `gen_random_uuid()` for upcoming Phase 2+ UUID primary keys).
* **Down Migration**: `DROP EXTENSION IF EXISTS pgcrypto;`
* **No Business Tables**: Per Phase 1 scope, no domain tables (`users`, `subjects`, `topics`, `resources`, `enrollments`, `progress`, `questions`, `quiz_attempts`, or social tables) are created in Phase 1. Domain tables begin in Phase 2 (`users`).
