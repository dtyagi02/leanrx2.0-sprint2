# Phase 5 — Data Integrity Verification & Rollback Strategy

---

## 1. Pre-Retirement Parity Verification Matrix

Before disconnecting MongoDB (`Sub-Phase 5B`) or removing backfill scripts (`Sub-Phase 5C`), every environment (local, staging, production) must verify full MongoDB-to-PostgreSQL parity without modifying source MongoDB records:

| Verification Check | Target Condition | Automated Mechanism |
|---|---|---|
| Source vs Destination Counts | `users (4==4)`, `subjects (2==2)`, `topics (10==10)`, `questions (10==10)`, `resources (9==9)`, `enrollments (2==2)`, `lesson_progress (9==9)`, `quiz_attempts (3==3)` | `db:migrate:users`, `db:migrate:curriculum`, `db:migrate:progress-quizzes` idempotent parity checks (`rejectedCount === 0`, `verified === true`) |
| Required Fields & Nullability | Zero null violations across NOT NULL PostgreSQL columns; `best_quiz_score` / `score` in `0..100` | Enforced by PostgreSQL DDL migrations `0002`–`0005` CHECK/NOT NULL constraints |
| Referential Integrity & Orphan Detection | Zero orphaned subjects, topics, enrollments, or progress rows; stale pre-migration deleted `resourceId`s logged in `staleResourceIdsSkipped` | Migration pre-validation (`validateSource*`) aborts on any orphan before write transactions |
| Duplicate & Conflicting Records | Case-insensitive unique username/subject/topic/resource constraints respected; `(student_id, subject_id)` and `(student_id, topic_id)` unique | Unique indexes & conflict checks verified in pre-backfill validation |
| Historical Quiz Snapshot Preservation | Original question text/options captured where live question existed; `null` preserved without fabrication where already deleted; immutable under `0005` triggers | Verified via `phase4.progress-quiz-migration.test.js` & `phase4.progress-quiz-repositories.test.js` |
| Idempotent Reruns | Re-running all 3 migration scripts yields `inserted: 0` and `verified: true` without mutating MongoDB source collections | Verified live in Phases 2, 3, and 4 |

---

## 2. MongoDB Archival & Rollback Strategy

1. **Source Preservation Until Cutover Sign-Off:**
   - MongoDB collections remain read-only/untouched during Sub-Phases 5A and 5B.
   - Before stopping the MongoDB service or removing models in Sub-Phase 5C, capture an immutable `mongodump` archive with checksums for audit retention.
2. **Low-Risk Revert Paths:**
   - **Sub-Phase 5A:** Pure internal code refactor (`*.constants.js`, `crypto.randomBytes`, dead file removal); zero schema/API/data impact — trivial Git revert.
   - **Sub-Phase 5B (Completed):** Normal startup and `/api/health` + `/api/health/ready` now use PostgreSQL exclusively; if an external monitor or migration check temporarily requires `MONGO_URI` connectivity during transition, `config/database.js` and `MONGO_URI` remain retained until Phase 5C and can be temporarily toggled back in `server.js` / `health.routes.js` via Git revert without affecting PostgreSQL data.
   - **Sub-Phase 5C (Completed):** Local `learnx` MongoDB archival backup (`backups/mongodb-learnx-2026-12-15T07-20-00Z/`) and idempotent PostgreSQL parity (`4, 2, 10, 10, 9, 2, 9, 3`) were verified before removing `*.model.js`/`database.js`, archiving backfill scripts & migration tests under `docs/architecture/phase-5/archive/mongodb-migration-tooling/`, and uninstalling `mongoose`. Note: staging and production environments were not accessible from this workstation and still require environment-specific parity & backup verification prior to external MongoDB teardown.
3. **Database Schema Integrity Guard:**
   - Do **not** execute `db:migrate:down` against live PostgreSQL environments during Phase 5; migrations `0001`–`0005` remain permanently active on `learnx` and `learnx_test`.
