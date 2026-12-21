# Phase 3 — Curriculum & Enrollment Implementation Overview

## 1. Scope Implemented

Phase 3 migrated five core domains from MongoDB to PostgreSQL as the sole source of truth:
- **Curriculum**: `subjects`, `topics` (+ normalized `topic_prerequisites`), `questions`, `resources`
- **Enrollments**: `enrollments`

Unmigrated domains remaining intentionally in MongoDB for Phase 4+:
- `lessonprogresses` (`LessonProgress`)
- `quizattempts` (`QuizAttempt`, preserving immutable historical grading snapshots)

---

## 2. Files Added & Modified

### Migrations & Scripts
- [`0003_curriculum_and_enrollments.sql`](../../../learnx-api/src/database/migrations/0003_curriculum_and_enrollments.sql): Enums, tables, composite topic FK `(topic_id, subject_id)`, CI unique indexes, normalized `topic_prerequisites`, triggers.
- [`migrateCurriculumAndEnrollments.js`](../../../learnx-api/src/database/scripts/migrateCurriculumAndEnrollments.js): Repeatable transactional MongoDB -> PostgreSQL backfill & field/FK verification (`npm --prefix learnx-api run db:migrate:curriculum`).
- [`package.json`](../../../learnx-api/package.json): Added `"db:migrate:curriculum"` script.

### Repositories, Mappers & Shared Utilities
- [`pgRepositoryUtils.js`](../../../learnx-api/src/utils/pgRepositoryUtils.js): Shared PG executor resolution, safe SQL `LIKE` escaping, constraint error translator, and `allocateTransitionalMongoId` / `getExternalEntityId`.
- [`subject.repository.js`](../../../learnx-api/src/modules/subjects/subject.repository.js) & [`subject.mapper.js`](../../../learnx-api/src/modules/subjects/subject.mapper.js)
- [`topic.repository.js`](../../../learnx-api/src/modules/topics/topic.repository.js) & [`topic.mapper.js`](../../../learnx-api/src/modules/topics/topic.mapper.js)
- [`question.repository.js`](../../../learnx-api/src/modules/questions/question.repository.js) & [`question.mapper.js`](../../../learnx-api/src/modules/questions/question.mapper.js)
- [`resource.repository.js`](../../../learnx-api/src/modules/resources/resource.repository.js) & [`resource.mapper.js`](../../../learnx-api/src/modules/resources/resource.mapper.js)
- [`enrollment.repository.js`](../../../learnx-api/src/modules/enrollments/enrollment.repository.js) & [`enrollment.mapper.js`](../../../learnx-api/src/modules/enrollments/enrollment.mapper.js)

### Services, Middleware & Seeding Cutover
- [`subject.service.js`](../../../learnx-api/src/modules/subjects/subject.service.js), [`topic.service.js`](../../../learnx-api/src/modules/topics/topic.service.js), [`question.service.js`](../../../learnx-api/src/modules/questions/question.service.js), [`resource.service.js`](../../../learnx-api/src/modules/resources/resource.service.js), [`enrollment.service.js`](../../../learnx-api/src/modules/enrollments/enrollment.service.js)
- [`enrollmentMiddleware.js`](../../../learnx-api/src/middleware/enrollmentMiddleware.js)
- [`progress.service.js`](../../../learnx-api/src/modules/progress/progress.service.js), [`quizAttempt.service.js`](../../../learnx-api/src/modules/quizzes/quizAttempt.service.js), [`analytics.service.js`](../../../learnx-api/src/modules/analytics/analytics.service.js), [`admin.service.js`](../../../learnx-api/src/modules/admin/admin.service.js)
- [`curriculumSeeder.js`](../../../learnx-api/src/seed/curriculumSeeder.js)

### Tests
- [`pgCurriculumTestHelper.js`](../../../learnx-api/tests/helpers/pgCurriculumTestHelper.js), [`pgIdentityTestHelper.js`](../../../learnx-api/tests/helpers/pgIdentityTestHelper.js)
- [`phase3.curriculum-enrollment-repositories.test.js`](../../../learnx-api/tests/phase3.curriculum-enrollment-repositories.test.js)
- [`phase3.curriculum-enrollment-migration.test.js`](../../../learnx-api/tests/phase3.curriculum-enrollment-migration.test.js)
- Updated existing Phase 2–4, Phase 6, and Phase 7 test assertions/spies where data source shifted cleanly from MongoDB to PostgreSQL.
