# LearnX — MongoDB Database Audit (Phase 0)

All schemas use Mongoose 8 (`mongoose: ^8.10.0`). Except `users`, every schema uses `createSchemaOptions(idFields)` (`src/utils/mongooseOptions.js`), which adds `{ timestamps: true }` (`createdAt`, `updatedAt`) and `toJSON`/`toObject` transforms converting `_id -> id` (string), specified ObjectId `idFields` -> string(s), and stripping `_id` and `__v`.

---

## 1. Entity-Relationship Overview

```mermaid
erDiagram
    USERS ||--o{ ENROLLMENTS : "enrolls (studentId)"
    SUBJECTS ||--o{ ENROLLMENTS : "has (subjectId)"
    SUBJECTS ||--o{ TOPICS : "contains (subjectId)"
    TOPICS ||--o{ RESOURCES : "contains (topicId)"
    SUBJECTS ||--o{ QUESTIONS : "categorizes (subjectId)"
    TOPICS ||--o{ QUESTIONS : "contains (topicId)"
    USERS ||--o{ LESSON_PROGRESSES : "tracks (studentId)"
    ENROLLMENTS ||--o{ LESSON_PROGRESSES : "owns (enrollmentId)"
    SUBJECTS ||--o{ LESSON_PROGRESSES : "scopes (subjectId)"
    TOPICS ||--o{ LESSON_PROGRESSES : "for (topicId)"
    USERS ||--o{ QUIZ_ATTEMPTS : "submits (studentId)"
    SUBJECTS ||--o{ QUIZ_ATTEMPTS : "assesses (subjectId)"
    TOPICS |o--o{ QUIZ_ATTEMPTS : "optionally assesses (topicId)"
```

---

## 2. Collection Inventory

### 1. `users` (`User` — `src/modules/auth/user.model.js`)
* **Fields**:
  * `_id`: `ObjectId` (PK)
  * `username`: `String`, required, unique, trimmed, lowercase, `minlength: 3`, `maxlength: 30`
  * `name`: `String`, optional, trimmed, default `''`
  * `passwordHash`: `String`, required, `select: false` (bcryptjs 10 rounds)
  * `role`: `String`, enum `['STUDENT', 'ADMIN']`, required, default `'STUDENT'`
  * `blocked`: `Boolean`, required, default `false`
  * `tokenVersion`: `Number`, required, default `0`
  * `createdAt`, `updatedAt`: `Date` (`timestamps: true`)
* **Indexes**: `{ username: 1 }` (unique), `{ role: 1 }`.
* **Serialization**: Custom `toJSON` sets `id`, strips `_id`, `__v`, `passwordHash`, `tokenVersion`; `toObject` strips `_id`, `__v`.
* **Key Queries**: `User.findOne({ username }).select('+passwordHash')` (login), `User.findById(sub)` (every `requireAuth`), `User.findByIdAndUpdate(..., { $inc: { tokenVersion: 1 } })` (logout/block).

### 2. `subjects` (`Subject` — `src/modules/subjects/subject.model.js`)
* **Fields**:
  * `_id`: `ObjectId`
  * `name`: `String`, required, trimmed, `maxlength: 150`
  * `description`: `String`, trimmed, `maxlength: 1000`, default `''`
  * `image`: `String`, trimmed, default `null`
  * `difficulty`: `String`, enum `['Beginner', 'Intermediate', 'Advanced', null]`, default `null`
  * `createdAt`, `updatedAt`: `Date`
* **Indexes**:
  * `{ name: 1 }` (`unique: true`, `collation: { locale: 'en', strength: 2 }` — case-insensitive unique)
  * `{ difficulty: 1 }`
  * `{ name: 'text', description: 'text' }` (Note: `listSubjects` actually uses escaped `RegExp(q, 'i')`, not `$text`!)
* **Transactional Operations**: `deleteSubjectCascade` (`subject.service.js`).

### 3. `topics` (`Topic` — `src/modules/topics/topic.model.js`)
* **Fields**:
  * `_id`: `ObjectId`
  * `subjectId`: `ObjectId` (`ref: 'Subject'`), required
  * `name`: `String`, required, trimmed, `maxlength: 150`
  * `description`: `String`, trimmed, `maxlength: 1000`, default `''`
  * `order`: `Number`, `min: 0`, default `1`
  * `difficulty`: `String`, enum `['Beginner', 'Intermediate', 'Advanced', null]`, default `null`
  * `estimatedMinutes`: `Number`, `min: 1`, default `null`
  * `prerequisites`: `String`, trimmed, `maxlength: 500`, default `null` (comma/semicolon-delimited topic names or IDs resolved in JS by `analytics.service.js` / `learningPathService.js`)
  * `createdAt`, `updatedAt`: `Date`
* **Indexes**: `{ subjectId: 1, order: 1 }`, `{ subjectId: 1, name: 1 }` (`unique: true`, `collation: { locale: 'en', strength: 2 }`).
* **Transactional Operations**: `deleteTopicCascade` (`topic.service.js`).

### 4. `questions` (`Question` — `src/modules/questions/question.model.js`)
* **Fields**:
  * `_id`: `ObjectId`
  * `subjectId`: `ObjectId` (`ref: 'Subject'`), required
  * `topicId`: `ObjectId` (`ref: 'Topic'`), required
  * `question`: `String`, required, trimmed, `maxlength: 1000`
  * `options`: `[String]`, required, validator `Array.isArray(v) && v.length === 4`
  * `correctAnswer`: `Number`, required, `min: 0`, `max: 3`
  * `explanation`: `String`, trimmed, `maxlength: 1000`, default `''`
  * `difficulty`: `String`, enum `['Easy', 'Medium', 'Hard', null]`, default `null`
  * `createdAt`, `updatedAt`: `Date`
* **Indexes**: `{ topicId: 1 }`, `{ subjectId: 1, topicId: 1 }`.
* **Important Queries**: Student reads use `.select('-correctAnswer -explanation')`; `progress.service.js` runs `Question.aggregate([{ $match: { topicId: { $in: topicIds } } }, { $group: { _id: '$topicId', count: { $sum: 1 } } }])`; `quizAttempt.service.js` loads full questions inside transaction to grade submissions.

### 5. `resources` (`Resource` — `src/modules/resources/resource.model.js`)
* **Fields**:
  * `_id`: `ObjectId`
  * `topicId`: `ObjectId` (`ref: 'Topic'`), required
  * `title`: `String`, required, trimmed, `maxlength: 200`
  * `description`: `String`, trimmed, `maxlength: 1000`, default `''`
  * `type`: `String`, enum `['Article', 'Video', 'Documentation', 'PDF', 'External Link', null]`, default `null`
  * `url`: `String`, required, trimmed, `maxlength: 2000`
  * `estimatedMinutes`: `Number`, `min: 1`, default `null`
  * `createdAt`, `updatedAt`: `Date`
* **Indexes**: `{ topicId: 1 }`, `{ topicId: 1, title: 1 }` (`unique: true`, `collation: { locale: 'en', strength: 2 }`).

### 6. `enrollments` (`Enrollment` — `src/modules/enrollments/enrollment.model.js`)
* **Fields**:
  * `_id`: `ObjectId`
  * `studentId`: `ObjectId` (`ref: 'User'`), required
  * `subjectId`: `ObjectId` (`ref: 'Subject'`), required
  * `status`: `String`, enum `['ENROLLED', 'IN_PROGRESS', 'COMPLETED']`, required, default `'ENROLLED'`
  * `enrolledAt`: `Date`, required, default `Date.now`
  * `completedAt`: `Date`, default `null`
  * `createdAt`, `updatedAt`: `Date`
* **Indexes**: `{ studentId: 1, subjectId: 1 }` (`unique: true`), `{ studentId: 1, status: 1 }`, `{ subjectId: 1, status: 1 }`.
* **Aggregations**: `admin.service.js` groups by `subjectId` counting enrollments and `status === 'COMPLETED'`.

### 7. `lessonprogresses` (`LessonProgress` — `src/modules/progress/lessonProgress.model.js`)
* **Fields**:
  * `_id`: `ObjectId`
  * `studentId`: `ObjectId` (`ref: 'User'`), required
  * `enrollmentId`: `ObjectId` (`ref: 'Enrollment'`), required
  * `subjectId`: `ObjectId` (`ref: 'Subject'`), required
  * `topicId`: `ObjectId` (`ref: 'Topic'`), required
  * `completedResourceIds`: `[ObjectId]` (`ref: 'Resource'`), default `[]` *(embedded ObjectId array)*
  * `completed`: `Boolean`, required, default `false`
  * `completedAt`: `Date`, default `null`
  * `lastAccessedAt`: `Date`, required, default `Date.now`
  * `bestQuizScore`: `Number`, `min: 0`, `max: 100`, default `null`
  * `lastQuizScore`: `Number`, `min: 0`, `max: 100`, default `null`
  * `quizPassed`: `Boolean`, required, default `false`
  * `lastQuizAt`: `Date`, default `null`
  * `createdAt`, `updatedAt`: `Date`
* **Indexes**: `{ studentId: 1, topicId: 1 }` (`unique: true`), `{ studentId: 1, subjectId: 1 }`, `{ enrollmentId: 1, completed: 1 }`.
* **Transactional Operations**: Updated in `completeResource`, `completeTopic`, and `recordTopicQuizOutcome`.

### 8. `quizattempts` (`QuizAttempt` — `src/modules/quizzes/quizAttempt.model.js`)
* **Fields**:
  * `_id`: `ObjectId`
  * `studentId`: `ObjectId` (`ref: 'User'`), required
  * `subjectId`: `ObjectId` (`ref: 'Subject'`), required
  * `topicId`: `ObjectId` (`ref: 'Topic'`), default `null`
  * `quizType`: `String`, enum `['SUBJECT', 'TOPIC']`, required
  * `score`: `Number` (`0..100`), required (plus `toJSON` virtual/computed field `percentage: ret.score`)
  * `total`: `Number` (`min: 1`), required
  * `correctCount`: `Number` (`min: 0`), required
  * `incorrectCount`: `Number` (`min: 0`), required
  * **Embedded Array `topicScores`**: `[{ topicId: ObjectId, correct: Number (>=0), total: Number (>=1), score: Number (0..100) }]` (`_id: false`, validator `length > 0`)
  * **Embedded Array `questionResults`**: `[{ questionId: ObjectId, subjectId: ObjectId, topicId: ObjectId, selectedAnswer: Number (-1..3), correctAnswer: Number (0..3), correct: Boolean, explanation: String }]` (`_id: false`, validator `length > 0`)
  * `date`: `Date`, required, default `Date.now`
  * `createdAt`, `updatedAt`: `Date`
* **Indexes**: `{ studentId: 1, date: -1, _id: -1 }`, `{ studentId: 1, subjectId: 1, date: -1, _id: -1 }`, `{ studentId: 1, topicId: 1, date: -1, _id: -1 }`, `{ subjectId: 1, date: -1 }`, `{ topicId: 1, date: -1 }`, `{ date: -1, _id: -1 }`.
* **Aggregations**: `admin.service.js` aggregates overall distinct `studentId` (`$addToSet`), per-subject average score, and `$unwind: '$topicScores'` for per-topic average & `< 60` count.

---

## 3. Seed & Demo Data

* `seedDemoAccounts()` (`src/seed/adminSeeder.js`): Creates `admin` (`ADMIN`) and `student` (`STUDENT`) with bcrypt-hashed passwords when missing.
* `seedCurriculum()` (`src/seed/curriculumSeeder.js`): Creates `'Java Programming'` (5 topics + questions + resources) and `'JavaScript'` (4 topics + questions + resources) if missing.
* Both run automatically only when `NODE_ENV === 'development'` or `SEED_DEMO_ACCOUNTS === 'true'`.

---

## 4. MongoDB-Specific Constructs Requiring Careful PostgreSQL Translation

1. **24-character ObjectId Strings**: Application code currently enforces 24-char lowercase hex strings (`isValidObjectId` in `src/utils/objectId.js`). PostgreSQL domains will use `UUID` primary keys with a separate dedicated UUID validation utility (maintaining strict separation between Mongo ObjectId and Postgres UUID validators rather than a generic dual-format validator).
2. **Case-Insensitive Collations (`{ locale: 'en', strength: 2 }`)**: Used on `subjects.name`, `(topics.subjectId, topics.name)`, and `(resources.topicId, resources.title)`. PostgreSQL needs `CITEXT` or functional `UNIQUE INDEX` on `LOWER(name)` / `(subject_id, LOWER(name))`.
3. **Embedded Arrays & Subdocuments**:
   * `Question.options` (`String[4]`): maps to `TEXT[]` (with `CHECK (cardinality(options) = 4)`) or normalized `question_options` table.
   * `LessonProgress.completedResourceIds` (`[ObjectId]`): currently has no DB-level FK integrity when resources are deleted (`progress.service.js` filters orphaned IDs in JS!). In PostgreSQL, normalize into a `lesson_resource_completions` join table with `ON DELETE CASCADE`.
   * `QuizAttempt.topicScores` & `QuizAttempt.questionResults`: embedded arrays; normalize into `quiz_attempt_topic_scores` and `quiz_attempt_question_results` child tables (preserving immutable historical answer/explanation snapshots even if a `Topic` or `Question` is later deleted — i.e., `ON DELETE SET NULL` or nullable FK!).
4. **Comma/Semicolon String Prerequisites (`Topic.prerequisites`)**: Currently free text matched by ID or topic name in JS (`resolvePrerequisites`). Target PostgreSQL design normalizes this into a `topic_prerequisites` relational join table referencing `topics(id)` via foreign keys (avoiding multi-ID columns or JSON fields).
5. **Multi-Collection Cascading Delete (`deleteTopicCascade`)**: Preserves `QuizAttempt` snapshots while deleting `Question`/`Resource`/`LessonProgress` and recalculating `Enrollment.status`. Foreign keys from `quiz_attempts` / child snapshot tables to `topics` and `questions` MUST NOT cascade-delete attempts on topic/question deletion (`ON DELETE SET NULL`), whereas `subjects` deletion DOES cascade-delete attempts!
6. **MongoDB `$unwind` / `$addToSet` Pipelines**: `admin.service.js` relies on Mongo aggregation pipelines that translate cleanly to SQL `COUNT(DISTINCT student_id)`, `AVG(score)`, and `JOIN`/`FILTER (WHERE score < 60)` queries on normalized tables.
