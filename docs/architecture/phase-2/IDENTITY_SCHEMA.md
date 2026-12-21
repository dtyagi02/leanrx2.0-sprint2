# Phase 2 — Identity Database Schema (`users`)

## 1. Overview

Migration file: [`0002_identity_users.sql`](../../../learnx-api/src/database/migrations/0002_identity_users.sql)

Phase 2 establishes PostgreSQL as the authoritative source of truth for user accounts (`users` table and `user_role` enum type), replacing reads and writes to the MongoDB `users` collection.

---

## 2. Role Design Evaluation

Before designing tables, the existing RBAC model was audited (`src/modules/auth/user.model.js`, `authMiddleware.js`, `enrollmentMiddleware.js`, and all route definitions):

- Every LearnX user has exactly one role (`STUDENT` or `ADMIN`).
- There are no dynamic permissions, custom role hierarchies, or multi-role assignments.
- Accordingly, a PostgreSQL enum type (`user_role`) plus scalar `users.role` column matches the approved Phase 0 schema without introducing unnecessary `roles` / `user_roles` join tables.

---

## 3. DDL Summary

### Enum Type: `user_role`
- Allowed values: `'STUDENT'`, `'ADMIN'`

### Table: `users`

| Column | PostgreSQL Type | Constraints | Notes |
|---|---|---|---|
| `id` | `UUID` | `PRIMARY KEY DEFAULT gen_random_uuid()` | Canonical PostgreSQL primary key |
| `legacy_mongo_id` | `VARCHAR(24)` | `UNIQUE`, `CHECK (legacy_mongo_id IS NULL OR legacy_mongo_id ~ '^[0-9a-f]{24}$')` | Preserves original MongoDB `_id` and acts as transitional FK reference for unmigrated MongoDB business domains (Phases 2–5) |
| `username` | `VARCHAR(30)` | `NOT NULL`, `CHECK (char_length(username) BETWEEN 3 AND 30)`, `CHECK (username = LOWER(username))` | Normalized lowercase login identifier |
| `name` | `VARCHAR(100)` | `NOT NULL DEFAULT ''` | Display name |
| `password_hash` | `TEXT` | `NOT NULL` | Preserved `bcryptjs` hash (`$2a$/$2b$`) |
| `role` | `user_role` | `NOT NULL DEFAULT 'STUDENT'` | Authorization role |
| `blocked` | `BOOLEAN` | `NOT NULL DEFAULT FALSE` | Immediately blocks login and active requests when `TRUE` |
| `token_version` | `INTEGER` | `NOT NULL DEFAULT 0`, `CHECK (token_version >= 0)` | Incremented on logout and admin blocking for immediate session revocation |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Preserved during MongoDB backfill |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Maintained automatically by `trg_users_set_updated_at` |

### Indexes & Triggers

- `uq_users_username_ci`: `UNIQUE INDEX ON users (LOWER(username))` (case-insensitive uniqueness without extension dependency)
- `idx_users_role`: `INDEX ON users (role)` (fast student roster & count queries)
- `set_updated_at()` + `trg_users_set_updated_at`: `BEFORE UPDATE` trigger keeping `updated_at` current on every update (token revocation, block toggle, profile edits)

---

## 4. Separate ID Validators

Per approved architecture decisions:
- PostgreSQL primary keys (`users.id`) are validated strictly by [`src/utils/uuid.js`](../../../learnx-api/src/utils/uuid.js) (`isValidUuid`, `assertUuid`).
- Legacy MongoDB ObjectIds (`users.legacy_mongo_id` and unmigrated MongoDB collection IDs) are validated strictly by [`src/utils/objectId.js`](../../../learnx-api/src/utils/objectId.js) (`isValidObjectId`, `assertObjectId`).
- Repository queries never share a generic validator across formats: `findById(id)` validates UUID and queries `WHERE id = $1`, while `findByLegacyMongoId(id)` validates ObjectId and queries `WHERE legacy_mongo_id = $1`.
