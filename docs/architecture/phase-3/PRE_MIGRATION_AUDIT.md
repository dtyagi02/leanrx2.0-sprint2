# Phase 3 — Pre-Implementation Audit & Schema Design

## 1. Existing Schemas & Verified Relationships

Inspected live Mongoose models, services, validation schemas, GraphQL schema, and local MongoDB `learnx` records (`subjects: 2`, `topics: 10`, `questions: 10`, `resources: 9`, `enrollments: 2`, `lessonprogresses: 9`, `quizattempts: 3`):

| Collection | Fields & Indexes | References / Dependencies | Status in Phase 3 |
|---|---|---|---|
| `subjects` | `name` (CI unique, max 150), `description` (max 1000, default `''`), `image` (`http`/`https` or `null`), `difficulty` (`Beginner`/`Intermediate`/`Advanced` or `null`), timestamps | Referenced by `Topic`, `Question`, `Enrollment`, `LessonProgress`, `QuizAttempt` | **Migrate to PostgreSQL** |
| `topics` | `subjectId` (`ObjectId`), `name` (per-subject CI unique, max 150), `description`, `order` (`>= 0`, default 1), `difficulty`, `estimatedMinutes` (`1..1440`), `prerequisites` (`String`, e.g. `'None'` or prerequisite topic names), timestamps | `subjectId -> Subject`; referenced by `Question`, `Resource`, `LessonProgress`, `QuizAttempt` | **Migrate to PostgreSQL (`topics` + `topic_prerequisites`)** |
| `questions` | `subjectId`, `topicId`, `question` (max 1000), `options` (`[String]` len 4), `correctAnswer` (`0..3`), `explanation`, `difficulty` (`Easy`/`Medium`/`Hard` or `null`), timestamps | `subjectId -> Subject`, `topicId -> Topic` (same subject enforced); snapshot-copied into `QuizAttempt.questionResults[]` | **Migrate to PostgreSQL** |
| `resources` | `topicId`, `title` (per-topic CI unique, max 200), `description`, `type` (`Article`/`Video`/`Documentation`/`PDF`/`External Link` or `null`), `url` (`http`/`https`), `estimatedMinutes` (`1..1440`), timestamps | `topicId -> Topic`; referenced in `LessonProgress.completedResourceIds[]` | **Migrate to PostgreSQL** |
| `enrollments` | `studentId`, `subjectId`, `(studentId, subjectId)` unique index, `status` (`ENROLLED`/`IN_PROGRESS`/`COMPLETED`), `enrolledAt`, `completedAt`, timestamps | `studentId -> users.legacy_mongo_id` (UUID resolved in PG), `subjectId -> Subject`; referenced by `LessonProgress.enrollmentId` | **Migrate to PostgreSQL** |
| `lessonprogresses` | `studentId`, `enrollmentId`, `subjectId`, `topicId`, `completedResourceIds[]`, `completed`, `completedAt`, `lastAccessedAt`, `bestQuizScore`, `lastQuizScore`, `quizPassed`, `lastQuizAt` | Remains in **MongoDB** during Phase 3 (`ObjectId` references!) | **Keep in MongoDB** |
| `quizattempts` | `studentId`, `subjectId`, `topicId`, `quizType`, `score`, `total`, `correctCount`, `incorrectCount`, `topicScores[]`, `questionResults[]`, `date` | Remains in **MongoDB** during Phase 3 (immutable historical snapshot) | **Keep in MongoDB** |

---

## 2. Discrepancies & Conflicts Resolved Before Coding

1. **Subject `published` / visibility flag**:
   - **Codebase Reality**: Neither `subject.model.js`, `subject.schema.js`, `subject.service.js`, `graphql.schema.js`, nor any frontend admin/student component has a `published` boolean or publish/unpublish endpoints (a text-search across the repository found only an empty-state string in `ReportsPage.jsx`). Public `/api/subjects` browsing exposes catalog `Subject` metadata directly, while `Topic`, `Question`, and `Resource` access is strictly gated behind active `Enrollment`, and Question `correctAnswer`/`explanation` remain restricted to `ADMIN`.
   - **Resolution**: Preserve the real application contracts (`Subject` catalog browsing vs `Enrollment`-gated curriculum content vs `ADMIN`-only answer/explanation projection) without inventing unbacked `published` endpoints or columns.

2. **`topic_prerequisites` Normalization vs Legacy `prerequisites` String Contract**:
   - **Approved Phase 0/1 Decision**: Represent topic prerequisites relationally in `topic_prerequisites(topic_id, prerequisite_topic_id)` instead of multi-ID/JSON columns.
   - **Codebase & Data Reality**: Existing MongoDB `topics` and REST/GraphQL payloads expose `prerequisites: String` (e.g. `'None'`, `'Java Basics'`, `'Object-Oriented Programming'`), and `analytics.service.js` parses comma-separated names or IDs via `resolvePrerequisites`.
   - **Resolution**: Create the normalized `topic_prerequisites` FK join table (`ON DELETE CASCADE`) **and** retain `topics.prerequisites VARCHAR(500) NULL` for backward-compatible string contracts (`'None'` / unresolved text). During creates, updates, and migration, matching sibling topics within the same subject populate `topic_prerequisites` rows cleanly while preserving the exact `prerequisites` response contract.

3. **MongoDB `ObjectId` Foreign-Key Compatibility Until Phase 4/5**:
   - **Codebase Reality**: `LessonProgress` and `QuizAttempt` remain in MongoDB using `Schema.Types.ObjectId` for `studentId`, `enrollmentId`, `subjectId`, `topicId`, `completedResourceIds[]`, and `questionResults[].questionId`, and their REST endpoints (`/api/progress/...`, `/api/quiz-attempts/...`) enforce `validateObjectIdParam` / `objectIdSchema`.
   - **Resolution**: Mirror Phase 2's proven compatibility bridge across `subjects`, `topics`, `questions`, `resources`, and `enrollments`:
     - PostgreSQL tables use canonical `UUID` primary keys (`id UUID PRIMARY KEY DEFAULT gen_random_uuid()`) and `UUID` foreign keys (`enrollments.student_id -> users(id)`, `topics.subject_id -> subjects(id)`, etc.).
     - Each migrated table retains a unique nullable `legacy_mongo_id VARCHAR(24)` holding the deterministic original MongoDB `_id` (for backfilled records) or an allocated transitional 24-hex ObjectId (for post-cutover PostgreSQL creates, with zero writes to MongoDB).
     - Each repository keeps UUID validation (`assertUuid`) strictly separate from ObjectId validation (`assertObjectId`) on dedicated `findById(uuid)` vs `findByLegacyMongoId(objectId)` methods.

4. **Transactions & Cross-Database Cascades**:
   - Multi-document/multi-table operations in `subject`, `topic`, `question`, `resource`, and `enrollment` services use `withPgTransaction` (PostgreSQL `BEGIN`/`COMMIT`/`ROLLBACK` + FK `ON DELETE CASCADE`).
   - Where `deleteSubjectCascade` or `deleteTopicCascade` also deletes unmigrated MongoDB `LessonProgress` (and `QuizAttempt` on Subject delete only — **never** on Topic delete, preserving historical QuizAttempt snapshots), PostgreSQL `withPgTransaction` commits first and MongoDB cleanup executes cleanly afterward without attempting unsafe distributed 2PC across heterogeneous databases.
