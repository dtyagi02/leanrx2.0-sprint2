# Phase 5 — Transaction, Concurrency & Data Integrity Analysis

---

## 1. Current MongoDB Transaction & Session Footprint

| Component | File | Current Usage | Replacement State in PostgreSQL |
|---|---|---|---|
| `withTransaction` | `learnx-api/src/utils/transaction.js` | Dead in `src/`; imported only by `tests/phase1.seeder-utils.test.js` | Superseded by `withPgTransaction` (`src/utils/postgresTransaction.js`) |
| `detectTransactionSupport`, `isReplicaSetSupported` | `learnx-api/src/config/database.js` | Called during `connectDatabase()` (`server.js:9`, `27`) | No runtime dependency; only checks `hello` replica set topology |
| `REQUIRE_TRANSACTIONS` | `learnx-api/src/config/env.js`, `.env`, `.env.example` | Passed into `connectDatabase` on startup | Obsolete once MongoDB startup connection is retired |
| `startTestReplicaSet` | `learnx-api/tests/helpers/replicaSetHelper.js` | Spawns temporary local `mongod --replSet rs0` inside 7 historical tests | No longer needed for progress/quiz/cascade atomicity; retained only until those tests drop Mongo harness calls |

---

## 2. Active PostgreSQL Transactional Guarantees

Zero cross-database writes or MongoDB multi-document sessions remain in runtime code:
- **Curriculum Cascades (`subject.service.js`, `topic.service.js`):** Execute inside `withPgTransaction` via relational FKs (`ON DELETE CASCADE` on topics/questions/resources/enrollments/progress; `ON DELETE SET NULL` on detached quiz attempt topic/question refs; post-lock enrollment recalculation).
- **Progress & Quiz Submissions (`progress.service.js`, `quizAttempt.service.js`):** Execute inside `withPgTransaction` with deterministic parent → child row locking (`enrollments` `FOR UPDATE` → sorted topic UUID `lesson_progress` `FOR UPDATE`), `ON CONFLICT` resource completion idempotency, and authoritative post-lock `completedAt` calculation.
- **Snapshot Immutability & Delete Guards (`0004` + `0005`):** DB triggers prevent arbitrary `UPDATE`, premature `SET NULL` pointer nullification while parents exist, and direct `DELETE` on `quiz_attempts`, `quiz_attempt_topic_scores`, and `quiz_attempt_question_results`.

---

## 3. Input Sanitization & Security Boundaries (`sanitizeMiddleware.js`)

- `learnx-api/src/middleware/sanitizeMiddleware.js` recursively strips object keys starting with `$` or containing `.` on `req.body`, `req.query`, and `req.params`.
- Historically introduced to prevent MongoDB query-operator injection (`$ne`, `$gt`, `$where`), it has zero runtime dependency on `mongoose` or MongoDB drivers and causes no conflict with PostgreSQL parameterized queries. Retaining it as defense-in-depth input hygiene (or renaming its comments) preserves existing middleware behavior (`phase1.auth-health.test.js`, `phase6.security.test.js`).
