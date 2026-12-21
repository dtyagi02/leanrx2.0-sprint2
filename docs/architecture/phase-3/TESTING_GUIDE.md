# Phase 3 — Testing Guide & Suite Verification

## 1. Test Isolation

- `learnx-api` tests run sequentially (`fileParallelism: false` in `vitest.config.js`).
- `getPgPool()` enforces `buildTestPostgresPoolConfig()` (`learnx_test`) whenever `NODE_ENV === 'test'`, preventing any test from targeting the `learnx` development database.
- [`pgIdentityTestHelper.js`](../../../learnx-api/tests/helpers/pgIdentityTestHelper.js) and [`pgCurriculumTestHelper.js`](../../../learnx-api/tests/helpers/pgCurriculumTestHelper.js) truncate PostgreSQL test tables in `beforeEach` while each integration suite isolates its MongoDB test URI or replica-set DB.

---

## 2. Test Commands

### Full Backend Regression & Integration Suite
```bash
npm --prefix learnx-api test
```

### Focused Phase 3 Tests Only
```bash
npx --prefix learnx-api vitest run tests/phase3.curriculum-enrollment-repositories.test.js tests/phase3.curriculum-enrollment-migration.test.js tests/phase3.enrollment-auth.test.js tests/phase3.progress-transactions.test.js tests/phase7.graphql-workspace.test.js
```

### Full Frontend Suite
```bash
npm --prefix learnx-mfe run test:run
```

---

## 3. Existing Tests Adapted for PostgreSQL Source-of-Truth Changes

Per project verification rules (zero weakened assertions):
1. [`phase2.curriculum-crud.test.js`](../../../learnx-api/tests/phase2.curriculum-crud.test.js), [`phase2.identity-migration.test.js`](../../../learnx-api/tests/phase2.identity-migration.test.js), [`phase6.security.test.js`](../../../learnx-api/tests/phase6.security.test.js): updated DB setup/count assertions from Mongoose `Subject`/`Topic`/`Question`/`Resource`/`Enrollment` models to PostgreSQL repositories (`subjectRepository`, `topicRepository`, `clearPgUsers`).
2. [`phase2.cascade-transactions.test.js`](../../../learnx-api/tests/phase2.cascade-transactions.test.js): updated cascade rollback spies from `Subject.deleteOne`/`Topic.deleteOne` to `subjectRepository.deleteById`/`topicRepository.deleteById`, and updated the standalone MongoDB test to confirm PostgreSQL curriculum cascades run transactionally even when MongoDB runs standalone.
3. [`phase3.enrollment-auth.test.js`](../../../learnx-api/tests/phase3.enrollment-auth.test.js): updated DB-level duplicate enrollment check from Mongo `Enrollment.collection.insertOne` (`11000`) to PostgreSQL `enrollmentRepository.createEnrollment` (`409` unique constraint).
4. [`phase3.progress-transactions.test.js`](../../../learnx-api/tests/phase3.progress-transactions.test.js), [`phase4.quiz-grading-progress.test.js`](../../../learnx-api/tests/phase4.quiz-grading-progress.test.js), [`phase4.hardening-verification.test.js`](../../../learnx-api/tests/phase4.hardening-verification.test.js): updated Enrollment status-save failure spies from `Enrollment.prototype.save` to `enrollmentRepository.updateStatusById` (confirming MongoDB `LessonProgress`/`QuizAttempt` still roll back atomically inside `withTransaction`).
5. [`phase4.analytics-admin.test.js`](../../../learnx-api/tests/phase4.analytics-admin.test.js): replaced `Enrollment.findByIdAndUpdate` test setup with `enrollmentRepository.updateStatusById`.
6. [`phase7.graphql-workspace.test.js`](../../../learnx-api/tests/phase7.graphql-workspace.test.js): updated `Enrollment.find`/`Topic.find` spies to `enrollmentRepository.getEnrolledSubjectsForStudent`, `enrollmentRepository.findByStudentId`, and `topicRepository.list` to verify loader deduplication and selective fetching against PostgreSQL.

---

## 4. Verified Results

- **Backend (`npm --prefix learnx-api test`)**: `17/17` files passed, `93/93` tests passed (`0` failed, `0` skipped).
- **Frontend (`npm --prefix learnx-mfe run test:run`)**: `17/17` files passed, `103/103` tests passed (`0` failed, `0` skipped).
