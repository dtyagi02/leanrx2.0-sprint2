# LearnX — MongoDB-to-PostgreSQL Migration Mapping (Phase 0)

> **Phase 0 Constraint**: Planning and risk assessment only. No migration script or database change has been executed.

---

## 1. Collection-to-Table Mapping

| MongoDB Collection | PostgreSQL Table(s) | Transformation Required | Migration Risks |
| :--- | :--- | :--- | :--- |
| `users` | `users` | Convert `_id` (`ObjectId`) -> `UUID` (+ `legacy_mongo_id` map); map `username` (already lowercase), `name`, `passwordHash` -> `password_hash`, `role` -> `user_role`, `blocked`, `tokenVersion` -> `token_version`, timestamps. | `passwordHash` compatibility (`bcryptjs` cost 10 hashes work identically in Node.js); `tokenVersion` must migrate verbatim so active valid sessions stay valid and revoked sessions stay rejected. |
| `subjects` | `subjects` | Convert `_id` -> `UUID`; enforce case-insensitive unique index on `LOWER(name)`; normalize empty/null `description` to `''`. | Legacy case-variant duplicates if existing Mongo DB lacked collation index initialization before data entry. |
| `topics` | `topics` + `topic_prerequisites` | Convert `_id`, `subjectId` -> `UUID` FKs; map `order` -> `order_index`; parse `prerequisites` string into normalized `topic_prerequisites` foreign-key rows (`topic_id`, `prerequisite_topic_id`). | Orphaned `topics` pointing to deleted `subjectId`; ambiguous comma/name `prerequisites` references across topics (name vs ObjectId matching). |
| `questions` | `questions` | Convert `_id`, `subjectId`, `topicId` -> `UUID` FKs; map `options` `[String]` -> `TEXT[]` (`cardinality = 4`); `correctAnswer` -> `correct_answer` (`SMALLINT`); `difficulty` -> `question_difficulty`. | Cross-subject mismatch (`question.subjectId !== topic.subjectId`) or `< 4` / `> 4` options in dirty legacy documents failing SQL `CHECK` constraints. |
| `resources` | `resources` | Convert `_id`, `topicId` -> `UUID` FKs; map `type` -> `resource_type`; enforce `UNIQUE (topic_id, LOWER(title))`. | Orphaned `topicId`, duplicate titles differing only by case, or URLs exceeding `VARCHAR(2000)`. |
| `enrollments` | `enrollments` | Convert `_id`, `studentId`, `subjectId` -> `UUID` FKs; map `status` -> `enrollment_status`; preserve `enrolledAt` / `completedAt` as `TIMESTAMPTZ`. | Orphaned `studentId`/`subjectId` or non-student role rows if DB was manually edited. |
| `lessonprogresses` | `lesson_progress` + `lesson_resource_completions` | Convert scalar fields + FKs (`student_id`, `enrollment_id`, `subject_id`, `topic_id`); explode `completedResourceIds[]` into `lesson_resource_completions(lesson_progress_id, resource_id)`. | `completedResourceIds[]` can contain stale IDs of deleted resources (`progress.service.js` filters them in JS); migration must drop orphaned resource IDs before inserting FK rows! |
| `quizattempts` | `quiz_attempts` + `quiz_attempt_topic_scores` + `quiz_attempt_question_results` | Convert scalar header (`score`, `total`, `correctCount`, `incorrectCount`, `date`); explode `topicScores[]` and `questionResults[]` into normalized child rows retaining `original_topic_id` / `original_question_id`. | Historical `QuizAttempt` snapshots intentionally outlive deleted `Topics` and `Questions`! Direct `NOT NULL` FKs to `topics`/`questions` would **fail** migration for attempts referencing deleted topics/questions; must use nullable FKs (`ON DELETE SET NULL`) + `original_*_id` text. |

---

## 2. Key Data Transformation Strategies

1. **ObjectId-to-PostgreSQL ID Conversion Strategy (Strict Separate Validators)**:
   * **PostgreSQL vs. MongoDB Rule**: New PostgreSQL entities use **`UUID` primary keys**, while unmigrated MongoDB entities **retain their 24-char ObjectIds**. Do **not** force a universal ID format across both databases or create a generic validator that accepts either format blindly without knowing which database/entity owns it.
   * **Migration Mapping & Validation**: Maintain **separate validation utilities** (`src/utils/objectId.js` for MongoDB-backed domains, and a dedicated UUID validation utility for PostgreSQL-backed domains). During backfill, map existing Mongo ObjectIds to deterministic UUIDs (e.g., UUIDv5 or a `legacy_mongo_id CHAR(24)` lookup map) so relational FKs resolve cleanly without rewriting unmigrated collections.
   * **Frontend Impact**: Frontend `apiClient.js`, `subjectService.js`, `progressService.js`, `studentService.js`, and `graphqlService.js` treat IDs as opaque strings (`String(id)`), so switching a migrated domain's IDs from 24-char hex strings to 36-char UUID strings works in UI/React Router once that domain switches to the PostgreSQL UUID validator.
2. **Embedded Document Normalization**:
   * `LessonProgress.completedResourceIds[]` -> `lesson_resource_completions` (skipping missing `Resource` IDs after logging).
   * `QuizAttempt.topicScores[]` -> `quiz_attempt_topic_scores` (preserving `position`/topic snapshot).
   * `QuizAttempt.questionResults[]` -> `quiz_attempt_question_results` (preserving `position` order, `selected_answer`, `correct_answer`, `is_correct`, `explanation`).
3. **Date & Timestamp Conversion**:
   * MongoDB UTC `Date` -> PostgreSQL `TIMESTAMPTZ`, serialized via `.toISOString()` to match existing REST JSON and GraphQL `DateTime` scalar contracts.
4. **Numeric Precision**:
   * Scores (`0..100`), `order`, `estimatedMinutes`, counts (`total`, `correctCount`, `incorrectCount`), and `selectedAnswer` (`-1..3`) are all integers (`SMALLINT`/`INTEGER`). Rounding (`Math.round(...)`) continues to use identical JS integer math or SQL `ROUND(...)::int`.
5. **Existing Password Hash Compatibility**:
   * `User.passwordHash` uses `bcryptjs` (`$2a$10$...`). Store verbatim as `TEXT` in `users.password_hash`; zero password resets required.
6. **Pre-Migration Data Integrity Checks**:
   * Verify no orphaned foreign references (`Topic -> Subject`, `Resource -> Topic`, `Question -> Topic/Subject`, `Enrollment -> User/Subject`, `LessonProgress -> Enrollment/Topic`).
   * Verify `LessonProgress.completedResourceIds` against existing `resources`; filter and log stale IDs.
   * Verify `QuizAttempt.topicScores` / `questionResults` referencing deleted `topics`/`questions` map `topic_id`/`question_id` to `NULL` while preserving `original_topic_id`/`original_question_id`.

---

## 3. Domain-by-Domain Migration Order & Rollback Strategy

Migration proceeds one domain at a time in topological FK dependency order, using `pg` with parameterized SQL inside Repository Pattern classes (`*.repository.js` introduced starting Phase 2), `node-pg-migrate` SQL migrations, and `withPgTransaction`. Once a domain is migrated and verified, PostgreSQL becomes its **sole source of truth** (no uncontrolled dual writes).

1. **Phase 1 — PostgreSQL Infrastructure Only**: Add `pg` connection pool, env config, `node-pg-migrate` SQL migration setup, initial infrastructure-level migration, `withPgTransaction` helper, PostgreSQL health check, separate UUID validation utility, isolated PG integration-test setup, and local docs. *(No user/auth migration, no business repositories, no domain tables, no Apollo Client changes.)*
2. **Phase 2 — Identity & Auth (`users`) + Repository Pattern**: Introduce the Repository Pattern (`user.repository.js`), migrate `users` (`UUID` PK, `token_version`, `bcryptjs` `password_hash`) to PostgreSQL as sole source of truth, and keep `/api/auth/*` REST endpoints, HttpOnly cookies, and security rules intact.
3. **Phase 3 — Curriculum Catalog (`subjects`, `topics`, `topic_prerequisites`, `questions`, `resources`)**: Migrate in strict parent-child FK order using dedicated repositories and normalized `topic_prerequisites` foreign keys.
4. **Phase 4 — Enrollments & Learning Progress (`enrollments`, `lesson_progress`, `lesson_resource_completions`)**: Depends on `users` + curriculum UUIDs. Use `withPgTransaction` / PL/pgSQL for atomic resource/topic completion and enrollment status recalculation.
5. **Phase 5 — Quizzes & Analytics (`quiz_attempts`, `quiz_attempt_topic_scores`, `quiz_attempt_question_results`, analytics & admin reports)**: Depends on `users`, `subjects`, `topics`, `questions`, and `lesson_progress` integration.
6. **Phase 6 — GraphQL Expansion & Apollo Client Migration**: Gradually migrate remaining REST consumers to GraphQL + Apollo Client while keeping `/api/auth/*` REST cookies intact and separating server cache (Apollo) from client UI/quiz-timer state.
7. **Phase 7 — New Community & Audit Domains**: Build new product features (`community_posts`, `community_comments`, `post_likes`, `user_follows`, `admin_audit_logs`) natively on PostgreSQL + GraphQL after core LMS migration is stable.

### Transaction & Rollback Strategy
* Batch backfill each domain inside PostgreSQL `BEGIN ... COMMIT` transactions with idempotent upserts (`ON CONFLICT DO NOTHING / DO UPDATE`) keyed by `legacy_mongo_id`.
* During dual-phase cutover, keep MongoDB intact as read-only backup per domain until verification counts, referential checks, and integration tests pass on PostgreSQL.
* Note on `withTransaction` (`503` standalone MongoDB behavior): As domains move to PostgreSQL, transactions are always natively supported by PostgreSQL (no replica-set constraint needed), while unmigrated MongoDB domains retain their existing `withTransaction` behavior.
