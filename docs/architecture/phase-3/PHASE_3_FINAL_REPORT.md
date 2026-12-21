# Phase 3 — Final Acceptance Report

## 1. Migration Status Summary

| Item | Status | Details |
|---|---|---|
| Schema Migration (`0003_curriculum_and_enrollments`) | Verified | Applied on both `learnx` and `learnx_test` (`3/3` applied, `0` pending; `down` + `up` tested) |
| Data Backfill (`db:migrate:curriculum`) | Verified | Local dev: `subjects: 2`, `topics: 10` (`topic_prerequisites: 7`), `questions: 10`, `resources: 9`, `enrollments: 2`, `verified: true` |
| Backend Test Suite (`npm --prefix learnx-api test`) | Passed | `17/17` files passed, `93/93` tests passed (`0` failed, `0` skipped) |
| Frontend Test Suite (`npm --prefix learnx-mfe run test:run`) | Passed | `17/17` files passed, `103/103` tests passed (`0` failed, `0` skipped) |

---

## 2. Database Ownership & Remaining MongoDB Domains

- **PostgreSQL sole source of truth**: `users`, `subjects`, `topics`, `topic_prerequisites`, `questions`, `resources`, `enrollments`.
- **MongoDB still active for runtime reads/writes**: `lessonprogresses` and `quizattempts`.
- **MongoDB preserved read-only as backup**: legacy `users`, `subjects`, `topics`, `questions`, `resources`, `enrollments` collections remain intact and untouched.

---

## 3. Verification Highlights

1. **Repository & Validator Isolation**: Every SQL query lives exclusively in `*.repository.js` using parameterized SQL (`pg`), strict `assertUuid` checks for PostgreSQL UUID operations, strict `assertObjectId` checks for `legacy_mongo_id` compatibility queries, and `withPgTransaction` for atomic multi-step writes/deletes.
2. **Cross-DB Compatibility**: Existing MongoDB `LessonProgress` and `QuizAttempt` records resolve cleanly against PostgreSQL `subjects`, `topics`, `questions`, `resources`, and `enrollments`. Historical `QuizAttempt` snapshots stay intact after PostgreSQL topic deletion (`deleteTopicCascade`).
3. **GraphQL `studentWorkspace`**: Combines PostgreSQL curriculum & enrollment data with MongoDB progress & quiz attempts without N+1 queries (loader deduplication verified `1` call per request) and never exposes `correctAnswer` or `explanation`.

---

## 4. Known Transitional Limitations & Phase 4 Readiness

- **Legacy ObjectId Bridge**: `legacy_mongo_id` remains on PostgreSQL tables (`users`, `subjects`, `topics`, `questions`, `resources`, `enrollments`) during Phase 3 so unmigrated MongoDB `LessonProgress` and `QuizAttempt` collections retain valid `Schema.Types.ObjectId` references without dual writes.
- **Standalone Subject Cascade**: PostgreSQL `withPgTransaction` commits curriculum cascades atomically, followed by MongoDB cleanup for unmigrated `LessonProgress`/`QuizAttempt` documents (no unsafe distributed 2PC across PostgreSQL and MongoDB).
- **Phase 4 Readiness**: **Ready for acceptance.** All infrastructure, schema migrations, backfill tooling, cross-DB adapters, and full regression suites pass without skips or failures. Stop here and await explicit approval before Phase 4 (`LessonProgress` & `QuizAttempt` migration).
