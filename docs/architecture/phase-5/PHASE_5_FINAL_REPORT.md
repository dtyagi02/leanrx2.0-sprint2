# Phase 5 — Final Report: MongoDB Retirement Audit & Migration Plan

**Phase Status:** Phase 5 Complete — Audit, **5A (Runtime Mongoose Decoupling)**, **5B (Runtime Infrastructure Decoupling)**, and **5C (Permanent MongoDB & Mongoose Retirement)** Complete & Verified  
**Target Outcome:** Safe, staged retirement of MongoDB and `mongoose` without breaking REST, GraphQL, or `learnx-mfe` contracts.

---

## 1. Executive Summary

Direct inspection of `learnx-api/`, `learnx-mfe/`, PostgreSQL `learnx`, and MongoDB `learnx` confirms:
1. **All 8 business collections** (`users`, `subjects`, `topics`, `questions`, `resources`, `enrollments`, `lessonprogresses`, `quizattempts`) have **already migrated** to PostgreSQL with exact live count parity (`4, 2, 10, 10, 9, 2, 9, 3` records respectively) and **zero** remaining runtime MongoDB queries in active REST routes or GraphQL resolvers.
2. **Remaining MongoDB coupling** is strictly limited to:
   - Fatal startup connection (`server.js`, `config/database.js`, `config/env.js`)
   - Health/readiness checks (`health.routes.js`: `/api/health` and `/api/health/ready`)
   - Constant enum imports triggering `mongoose.model(...)` registration (`analytics.service.js`, `enrollment.repository.js`, `progress.service.js`, `topic.service.js`, `subject/topic/question/resource.schema.js`)
   - Helper calls using `mongoose.Types.ObjectId` for 24-hex string generation/validation (`identity.service.js`, `pgRepositoryUtils.js`, `objectId.js`)
   - Dead legacy files (`auth.routes.js`, `auth.controller.js`, `auth.service.js`, `utils/transaction.js`)
   - Historical backfill scripts (`migrateUsers.js`, `migrateCurriculumAndEnrollments.js`, `migrateProgressAndQuizzes.js`) & `*.model.js` schemas
   - Test suite setup/helpers (15/19 test files + `replicaSetHelper.js`) and `package.json` dependency (`"mongoose": "^8.10.0"`).

---

## 2. Recommended Sub-Phase Plan

- **Sub-Phase 5A (Runtime `mongoose` Decoupling) — COMPLETE:** Extracted `enrollment/subject/question/resource.constants.js`, replaced `allocateTransitionalMongoId()` (`crypto.randomBytes(12).toString('hex')`) and `objectId.js` (`^[0-9a-f]{24}$`), removed confirmed dead `auth.*` & `utils/transaction.js` files, added [phase5a.runtime-decoupling.test.js](../../../learnx-api/tests/phase5a.runtime-decoupling.test.js), and verified `20/20` backend suites (`101/101`), `17/17` frontend suites (`107/107`), and all 3 Vite builds passing. See [PHASE_5A_IMPLEMENTATION.md](./PHASE_5A_IMPLEMENTATION.md).
- **Sub-Phase 5B (Health, Startup & Test Independence) — COMPLETE:** Decoupled `server.js` startup/shutdown from MongoDB (validating PostgreSQL on startup and draining `closePgPool()`), updated `GET /api/health` and `GET /api/health/ready` (`{ postgres }`) to depend solely on PostgreSQL, removed `REQUIRE_TRANSACTIONS`, stripped Mongo/replica-set harness boilerplate from all 12 PostgreSQL-only test suites, added [phase5b.mongodb-independence.test.js](../../../learnx-api/tests/phase5b.mongodb-independence.test.js), and verified live `server.js` + `21/21` backend tests (`102/102`), `17/17` frontend tests (`107/107`), and all 3 Vite builds passing with MongoDB unavailable. See [PHASE_5B_PRE_IMPLEMENTATION_AUDIT.md](./PHASE_5B_PRE_IMPLEMENTATION_AUDIT.md) and [PHASE_5B_IMPLEMENTATION.md](./PHASE_5B_IMPLEMENTATION.md).
- **Sub-Phase 5C (Archival & Package Removal) — COMPLETE:** Verified live MongoDB→PG parity (`4, 2, 10, 10, 9, 2, 9, 3`), captured and verified archival backup (`backups/mongodb-learnx-2026-12-15T07-20-00Z/`), removed `*.model.js` & `config/database.js`, archived historical migration scripts & tests under `docs/architecture/phase-5/archive/mongodb-migration-tooling/`, removed `MONGO_URI`, updated `learnx-mfe/e2e/global-setup.mjs` to PostgreSQL, uninstalled `mongoose` (`removed 20 packages`), updated docs, and verified `18/18` backend tests (`96/96`), `17/17` frontend tests (`107/107`), and all 3 Vite builds passing cleanly. See [PHASE_5C_PRE_RETIREMENT_AUDIT.md](./PHASE_5C_PRE_RETIREMENT_AUDIT.md) and [PHASE_5C_IMPLEMENTATION.md](./PHASE_5C_IMPLEMENTATION.md).
- **Optional Future Sub-Phase 5D (External ID Cutover):** Independently evaluate replacing external 24-hex compatibility IDs (`legacy_mongo_id`) with PostgreSQL UUIDs across API/frontend if desired later.

---

## 3. Unresolved Questions & Safeguards Requiring Confirmation Before Phase 5 Implementation

1. **`GET /api/health` & `GET /api/health/ready` Contract Approval:** Confirm whether external monitors expect `/api/health/ready` to drop the `databases.mongodb` key or return `databases: { postgres: 'connected' }` (and verify updating `phase1.auth-health.test.js` & `phase1.postgres-unit.test.js` expectations).
2. **Legacy Pre-Cutover JWTs & `allocateTransitionalMongoId()` Retention:** Confirm keeping 24-hex `legacy_mongo_id` API compatibility in 5A–5C (via Node `crypto`) and deferring any UUID API breaking cutover to optional 5D.
3. **Production MongoDB Backfill Window & Archive Confirmation:** Confirm all target environments have executed Phases 2–4 backfill scripts with `verified: true` and captured a `mongodump` archive before Sub-Phase 5C model/script removal.
4. **Legacy `assig2/` Directory Scope:** Confirm legacy Java/Spring Boot folder `assig2/` remains untouched as out-of-scope historical code.

---

## 4. Verification & Boundary Status (Updated Through Phase 5C)

- PostgreSQL (`pg` + `node-pg-migrate` migrations `0001`–`0005`) is the sole active and installed database across `learnx-api`, `learnx-mfe`, `e2e/global-setup.mjs`, health/readiness endpoints, and all automated test suites.
- `mongoose` has been permanently uninstalled from `learnx-api/package.json` (`0` Mongoose/MongoDB packages in `package-lock.json`), obsolete `*.model.js` schemas and `src/config/database.js` are deleted, and historical MongoDB backfill scripts & migration tests are frozen under `docs/architecture/phase-5/archive/mongodb-migration-tooling/`. External 24-hex compatibility API IDs (`legacy_mongo_id`) remain unchanged.
- Staging and production environments remain externally unverified from this local workstation.
