# LearnX — Preliminary PostgreSQL Target Schema (Phase 0)

> **Phase 0 Constraint**: This document proposes a preliminary relational schema for future migration phases. **No database tables, SQL migrations, or PL/pgSQL functions/triggers have been created.**

---

## 1. Existing vs. Planned Functionality Separation

* **Part A — Existing LMS Tables (Direct MongoDB Migration)**: `users`, `subjects`, `topics`, `topic_prerequisites` *(approved normalized table for `Topic.prerequisites`)*, `questions`, `resources`, `enrollments`, `lesson_progress`, `lesson_resource_completions`, `quiz_attempts`, `quiz_attempt_topic_scores`, `quiz_attempt_question_results`.
* **Part B — Planned New Domain Tables (Do Not Exist in Current Codebase)**: `community_posts`, `community_comments`, `post_likes`, `user_follows`, `admin_audit_logs`.

---

## 2. Proposed Types, Extensions & ID Strategy

* **Extension**: `citext` (or functional `LOWER(...)` unique indexes) to replicate MongoDB `{ locale: 'en', strength: 2 }` uniqueness; `pgcrypto` for `gen_random_uuid()` if UUIDs are adopted.
* **Primary Key & ID Strategy**: All PostgreSQL entities use `UUID` primary keys (`DEFAULT gen_random_uuid()` via `node-pg-migrate` SQL migrations). Existing MongoDB entities retain ObjectIds until each domain migrates; separate validation utilities are maintained (`objectId` validator for Mongo domains vs `uuid` validator for PostgreSQL domains—no universal generic validator). During backfill, `legacy_mongo_id CHAR(24)` (or deterministic UUID mapping) resolves historical references.
* **Data Access**: Parameterized SQL via `pg` strictly inside `*.repository.js` files (introduced per domain starting Phase 2, with `withPgTransaction`).
* **Enums** (PostgreSQL `CREATE TYPE` or `CHECK` constraints):
  * `user_role`: `'STUDENT'`, `'ADMIN'`
  * `difficulty_level`: `'Beginner'`, `'Intermediate'`, `'Advanced'`
  * `question_difficulty`: `'Easy'`, `'Medium'`, `'Hard'`
  * `resource_type`: `'Article'`, `'Video'`, `'Documentation'`, `'PDF'`, `'External Link'`
  * `enrollment_status`: `'ENROLLED'`, `'IN_PROGRESS'`, `'COMPLETED'`
  * `quiz_type`: `'SUBJECT'`, `'TOPIC'`

---

## 3. Part A: Existing LMS Domain Tables

### 3.1 Identity (`users`)
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PK` | Mapped from `User._id` |
| `username` | `VARCHAR(30)` | `NOT NULL, UNIQUE` (`LOWER(username)` / `CITEXT`), `CHECK (char_length(username) >= 3)` | Normalized lowercase |
| `name` | `VARCHAR(100)` | `NOT NULL DEFAULT ''` | Display name |
| `password_hash` | `TEXT` | `NOT NULL` | Existing `bcryptjs` hash (`$2a$/$2b$`) |
| `role` | `user_role` | `NOT NULL DEFAULT 'STUDENT'` | Enum |
| `blocked` | `BOOLEAN` | `NOT NULL DEFAULT FALSE` | Access flag |
| `token_version` | `INTEGER` | `NOT NULL DEFAULT 0, CHECK (token_version >= 0)` | Session revocation counter |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | |
* **Indexes**: `UNIQUE (LOWER(username))`, `INDEX (role)`.

### 3.2 Curriculum (`subjects`, `topics`, `topic_prerequisites`, `questions`, `resources`)

#### `subjects`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PK` | |
| `name` | `VARCHAR(150)` | `NOT NULL` | Case-insensitive unique |
| `description` | `VARCHAR(1000)` | `NOT NULL DEFAULT ''` | |
| `image` | `TEXT` | `NULL` | `http://`/`https://` validated |
| `difficulty` | `difficulty_level` | `NULL` | |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | |
* **Constraints & Indexes**: `CREATE UNIQUE INDEX uq_subjects_name_ci ON subjects (LOWER(name))`, `INDEX (difficulty)`, optional GIN trigram/tsvector index on `(name, description)`.

#### `topics`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PK` | |
| `subject_id` | `UUID` | `NOT NULL, FK -> subjects(id) ON DELETE CASCADE` | `N:1` to `subjects` |
| `name` | `VARCHAR(150)` | `NOT NULL` | |
| `description` | `VARCHAR(1000)` | `NOT NULL DEFAULT ''` | |
| `order_index` | `INTEGER` | `NOT NULL DEFAULT 1, CHECK (order_index >= 0)` | Maps to `order` |
| `difficulty` | `difficulty_level` | `NULL` | |
| `estimated_minutes` | `INTEGER` | `NULL, CHECK (estimated_minutes BETWEEN 1 AND 1440)` | |
| `legacy_prerequisites` | `VARCHAR(500)` | `NULL` | Temporary backfill source column only if needed during ETL; target prerequisite links live exclusively in `topic_prerequisites` (avoid multi-ID columns/JSON long term). |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | |
* **Constraints & Indexes**: `CREATE UNIQUE INDEX uq_topics_subject_name_ci ON topics (subject_id, LOWER(name))`, `INDEX (subject_id, order_index)`.

#### `topic_prerequisites` *(Normalization of `Topic.prerequisites`)*
| Column | Type | Constraints |
| :--- | :--- | :--- |
| `topic_id` | `UUID` | `PK (topic_id, prerequisite_topic_id), FK -> topics(id) ON DELETE CASCADE` |
| `prerequisite_topic_id` | `UUID` | `PK, FK -> topics(id) ON DELETE CASCADE, CHECK (topic_id <> prerequisite_topic_id)` |
* **Cardinality**: `M:N` self-relationship on `topics`.

#### `questions`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PK` | |
| `subject_id` | `UUID` | `NOT NULL, FK -> subjects(id) ON DELETE CASCADE` | |
| `topic_id` | `UUID` | `NOT NULL, FK -> topics(id) ON DELETE CASCADE` | Must match `topics.subject_id` |
| `question` | `VARCHAR(1000)` | `NOT NULL` | |
| `options` | `TEXT[]` | `NOT NULL, CHECK (cardinality(options) = 4)` | Or child `question_options` table |
| `correct_answer` | `SMALLINT` | `NOT NULL, CHECK (correct_answer BETWEEN 0 AND 3)` | Restricted to `ADMIN` & server grading |
| `explanation` | `VARCHAR(1000)` | `NOT NULL DEFAULT ''` | Restricted to `ADMIN` & graded attempts |
| `difficulty` | `question_difficulty` | `NULL` | |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | |
* **Indexes**: `INDEX (topic_id)`, `INDEX (subject_id, topic_id)`.

#### `resources`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PK` | |
| `topic_id` | `UUID` | `NOT NULL, FK -> topics(id) ON DELETE CASCADE` | |
| `title` | `VARCHAR(200)` | `NOT NULL` | |
| `description` | `VARCHAR(1000)` | `NOT NULL DEFAULT ''` | |
| `type` | `resource_type` | `NULL` | |
| `url` | `VARCHAR(2000)` | `NOT NULL` | |
| `estimated_minutes` | `INTEGER` | `NULL, CHECK (estimated_minutes BETWEEN 1 AND 1440)` | |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | |
* **Constraints & Indexes**: `CREATE UNIQUE INDEX uq_resources_topic_title_ci ON resources (topic_id, LOWER(title))`, `INDEX (topic_id)`.

### 3.3 Enrollments & Learning Progress

#### `enrollments`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PK` | |
| `student_id` | `UUID` | `NOT NULL, FK -> users(id) ON DELETE CASCADE` | |
| `subject_id` | `UUID` | `NOT NULL, FK -> subjects(id) ON DELETE CASCADE` | |
| `status` | `enrollment_status` | `NOT NULL DEFAULT 'ENROLLED'` | |
| `enrolled_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | |
| `completed_at` | `TIMESTAMPTZ` | `NULL` | |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | |
* **Constraints & Indexes**: `UNIQUE (student_id, subject_id)`, `INDEX (student_id, status)`, `INDEX (subject_id, status)`.

#### `lesson_progress`
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PK` | |
| `student_id` | `UUID` | `NOT NULL, FK -> users(id) ON DELETE CASCADE` | |
| `enrollment_id` | `UUID` | `NOT NULL, FK -> enrollments(id) ON DELETE CASCADE` | |
| `subject_id` | `UUID` | `NOT NULL, FK -> subjects(id) ON DELETE CASCADE` | |
| `topic_id` | `UUID` | `NOT NULL, FK -> topics(id) ON DELETE CASCADE` | |
| `completed` | `BOOLEAN` | `NOT NULL DEFAULT FALSE` | |
| `completed_at` | `TIMESTAMPTZ` | `NULL` | |
| `last_accessed_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | |
| `best_quiz_score` | `SMALLINT` | `NULL, CHECK (best_quiz_score BETWEEN 0 AND 100)` | |
| `last_quiz_score` | `SMALLINT` | `NULL, CHECK (last_quiz_score BETWEEN 0 AND 100)` | |
| `quiz_passed` | `BOOLEAN` | `NOT NULL DEFAULT FALSE` | |
| `last_quiz_at` | `TIMESTAMPTZ` | `NULL` | |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | |
* **Constraints & Indexes**: `UNIQUE (student_id, topic_id)`, `INDEX (student_id, subject_id)`, `INDEX (enrollment_id, completed)`.

#### `lesson_resource_completions` *(Replaces `LessonProgress.completedResourceIds[]`)*
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `lesson_progress_id` | `UUID` | `PK (lesson_progress_id, resource_id), FK -> lesson_progress(id) ON DELETE CASCADE` | |
| `resource_id` | `UUID` | `PK, FK -> resources(id) ON DELETE CASCADE` | Automatically prevents stale deleted IDs |
| `completed_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | |
* **Cardinality**: `M:N` between `lesson_progress` and `resources`.

### 3.4 Assessments & Quiz Attempts

> **Snapshot Integrity Rule**: Deleting a `Subject` deletes its `quiz_attempts` (`ON DELETE CASCADE`). Deleting a `Topic` or `Question` **must preserve** historical `quiz_attempts` snapshots, so `topic_id` / `question_id` FKs use `ON DELETE SET NULL`.

#### `quiz_attempts`
| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | `UUID` | `PK` |
| `student_id` | `UUID` | `NOT NULL, FK -> users(id) ON DELETE CASCADE` |
| `subject_id` | `UUID` | `NOT NULL, FK -> subjects(id) ON DELETE CASCADE` |
| `topic_id` | `UUID` | `NULL, FK -> topics(id) ON DELETE SET NULL` |
| `quiz_type` | `quiz_type` | `NOT NULL` |
| `score` | `SMALLINT` | `NOT NULL, CHECK (score BETWEEN 0 AND 100)` |
| `total` | `INTEGER` | `NOT NULL, CHECK (total >= 1)` |
| `correct_count` | `INTEGER` | `NOT NULL, CHECK (correct_count >= 0)` |
| `incorrect_count` | `INTEGER` | `NOT NULL, CHECK (incorrect_count >= 0)` |
| `attempted_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` |
* **Constraints & Indexes**: `CHECK ((quiz_type = 'SUBJECT' AND topic_id IS NULL) OR (quiz_type = 'TOPIC'))`, `INDEX (student_id, attempted_at DESC, id DESC)`, `INDEX (subject_id, attempted_at DESC)`, `INDEX (topic_id, attempted_at DESC)`.

#### `quiz_attempt_topic_scores` *(Normalized `QuizAttempt.topicScores[]`)*
| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | `UUID` | `PK` |
| `attempt_id` | `UUID` | `NOT NULL, FK -> quiz_attempts(id) ON DELETE CASCADE` |
| `topic_id` | `UUID` | `NULL, FK -> topics(id) ON DELETE SET NULL` |
| `original_topic_id` | `TEXT` | `NOT NULL` (retains topic identity even after topic deletion for historical display) |
| `correct` | `INTEGER` | `NOT NULL, CHECK (correct >= 0)` |
| `total` | `INTEGER` | `NOT NULL, CHECK (total >= 1)` |
| `score` | `SMALLINT` | `NOT NULL, CHECK (score BETWEEN 0 AND 100)` |
* **Indexes**: `INDEX (attempt_id)`, `INDEX (topic_id)`.

#### `quiz_attempt_question_results` *(Normalized `QuizAttempt.questionResults[]`)*
| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | `UUID` | `PK` |
| `attempt_id` | `UUID` | `NOT NULL, FK -> quiz_attempts(id) ON DELETE CASCADE` |
| `question_id` | `UUID` | `NULL, FK -> questions(id) ON DELETE SET NULL` |
| `original_question_id` | `TEXT` | `NOT NULL` |
| `subject_id` | `UUID` | `NOT NULL, FK -> subjects(id) ON DELETE CASCADE` |
| `topic_id` | `UUID` | `NULL, FK -> topics(id) ON DELETE SET NULL` |
| `selected_answer` | `SMALLINT` | `NOT NULL, CHECK (selected_answer BETWEEN -1 AND 3)` |
| `correct_answer` | `SMALLINT` | `NOT NULL, CHECK (correct_answer BETWEEN 0 AND 3)` |
| `is_correct` | `BOOLEAN` | `NOT NULL` |
| `explanation` | `VARCHAR(1000)` | `NOT NULL DEFAULT ''` |
| `position` | `INTEGER` | `NOT NULL DEFAULT 0` (preserves submission review order) |

---

## 4. Part B: Planned New Domain Tables (Not Yet Implemented)

### 4.1 Community (`community_posts`, `community_comments`, `post_likes`, `user_follows`)

* **`community_posts`** (`1:N` from `users`, optional `N:1` to `subjects`/`topics`):
  * `id UUID PK`, `author_id UUID NOT NULL FK -> users(id) ON DELETE CASCADE`, `subject_id UUID NULL FK -> subjects(id) ON DELETE SET NULL`, `topic_id UUID NULL FK -> topics(id) ON DELETE SET NULL`, `title VARCHAR(200) NOT NULL`, `body TEXT NOT NULL`, `likes_count INTEGER NOT NULL DEFAULT 0`, `comments_count INTEGER NOT NULL DEFAULT 0`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.
  * Indexes: `(created_at DESC)`, `(author_id, created_at DESC)`, `(subject_id, created_at DESC)`.
* **`community_comments`** (`1:N` from `community_posts` & `users`):
  * `id UUID PK`, `post_id UUID NOT NULL FK -> community_posts(id) ON DELETE CASCADE`, `author_id UUID NOT NULL FK -> users(id) ON DELETE CASCADE`, `parent_comment_id UUID NULL FK -> community_comments(id) ON DELETE CASCADE`, `body TEXT NOT NULL`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.
  * Indexes: `(post_id, created_at ASC)`, `(author_id)`.
* **`post_likes`** (`M:N` users $\leftrightarrow$ posts):
  * `user_id UUID NOT NULL FK -> users(id) ON DELETE CASCADE`, `post_id UUID NOT NULL FK -> community_posts(id) ON DELETE CASCADE`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.
  * Primary Key / Unique Constraint: `PRIMARY KEY (user_id, post_id)` (prevents duplicate likes at DB level).
* **`user_follows`** (`M:N` users $\leftrightarrow$ users):
  * `follower_id UUID NOT NULL FK -> users(id) ON DELETE CASCADE`, `followee_id UUID NOT NULL FK -> users(id) ON DELETE CASCADE`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.
  * Constraints: `PRIMARY KEY (follower_id, followee_id)`, `CHECK (follower_id <> followee_id)` (prevents duplicate follows and self-follows).

### 4.2 Administration Audit Logs (`admin_audit_logs`)
* `id UUID PK`, `actor_id UUID NULL FK -> users(id) ON DELETE SET NULL`, `action VARCHAR(80) NOT NULL` (e.g. `'STUDENT_BLOCKED'`, `'SUBJECT_DELETED'`), `target_type VARCHAR(50) NOT NULL`, `target_id TEXT NOT NULL`, `metadata JSONB NOT NULL DEFAULT '{}'`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.
* Indexes: `(actor_id, created_at DESC)`, `(target_type, target_id)`, `(created_at DESC)`.

---

## 5. High-Value PL/pgSQL Opportunities (Future Phase)

1. **Atomic Resource & Topic Completion + Enrollment Status Recalculation**:
   * A PL/pgSQL procedure/function can perform resource/topic completion checks (counting valid topic `resources` + checking `quiz_passed >= 60%`), `lesson_progress` upsert, and `enrollments.status` recalculation (`ENROLLED`/`IN_PROGRESS`/`COMPLETED`) in one ACID round-trip with `SELECT ... FOR UPDATE` row locking.
2. **Topic Cascade Deletion with Enrollment Recalculation**:
   * Cleanly deletes `questions`, `resources`, `lesson_progress`, detaches snapshot FKs (`SET NULL` on `quiz_attempts` / score tables while retaining `original_topic_id`), removes `topic`, and recomputes affected `enrollments` inside one atomic SQL transaction.
3. **Quiz Grading & Progress Integration Function (or Repository Transaction)**:
   * Ensures `quiz_attempts`, `quiz_attempt_topic_scores`, `quiz_attempt_question_results`, `lesson_progress`, and `enrollments` commit or roll back atomically.
4. **Social Counter & Audit Consistency**:
   * Triggers or PL/pgSQL helpers for `community_posts.likes_count` / `comments_count` (or derived views/queries) and `updated_at` timestamp maintenance.
