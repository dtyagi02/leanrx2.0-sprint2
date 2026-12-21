# Phase 4 — Learning Progress Relational Schema

**Migration:** `learnx-api/src/database/migrations/0004_learning_progress_and_quiz_attempts.sql`  
**Mapper & Repository:** `learnx-api/src/modules/progress/progress.mapper.js`, `learnx-api/src/modules/progress/progress.repository.js`

---

## 1. Parent Unique Keys Added for Composite Integrity

Before adding tables, `0004` runs a pre-check block verifying uniqueness and adds:
- `enrollments`: `CONSTRAINT uq_enrollments_id_student_subject UNIQUE (id, student_id, subject_id)`
- `resources`: `CONSTRAINT uq_resources_id_topic UNIQUE (id, topic_id)`
- `questions`: `CONSTRAINT uq_questions_id_subject UNIQUE (id, subject_id)`

(`topics` already carried `UNIQUE (id, subject_id)` from `0003_curriculum_and_enrollments.sql`.)

---

## 2. `lesson_progress`

| Column | Type | Constraints & Defaults |
|---|---|---|
| `id` | `UUID` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `legacy_mongo_id` | `VARCHAR(24)` | `UNIQUE`, `CHECK (legacy_mongo_id IS NULL OR legacy_mongo_id ~ '^[0-9a-f]{24}$')` |
| `student_id` | `UUID` | `NOT NULL` |
| `enrollment_id` | `UUID` | `NOT NULL` |
| `subject_id` | `UUID` | `NOT NULL` |
| `topic_id` | `UUID` | `NOT NULL` |
| `completed` | `BOOLEAN` | `NOT NULL DEFAULT FALSE` |
| `completed_at` | `TIMESTAMPTZ` | Nullable |
| `last_accessed_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` |
| `best_quiz_score` | `SMALLINT` | `CHECK (best_quiz_score IS NULL OR best_quiz_score BETWEEN 0 AND 100)` |
| `last_quiz_score` | `SMALLINT` | `CHECK (last_quiz_score IS NULL OR last_quiz_score BETWEEN 0 AND 100)` |
| `quiz_passed` | `BOOLEAN` | `NOT NULL DEFAULT FALSE` |
| `last_quiz_at` | `TIMESTAMPTZ` | Nullable |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` + `trg_lesson_progress_set_updated_at` |

### Constraints & Indexes
- `uq_lesson_progress_student_topic UNIQUE (student_id, topic_id)`
- `uq_lesson_progress_id_topic UNIQUE (id, topic_id)`
- `fk_lp_enrollment_student_subject`: `FOREIGN KEY (enrollment_id, student_id, subject_id) REFERENCES enrollments(id, student_id, subject_id) ON DELETE CASCADE`
- `fk_lp_topic_subject`: `FOREIGN KEY (topic_id, subject_id) REFERENCES topics(id, subject_id) ON DELETE CASCADE`
- Indexes: `idx_lesson_progress_student_subject (student_id, subject_id)`, `idx_lesson_progress_enrollment_completed (enrollment_id, completed)`

---

## 3. `lesson_resource_completions`

Normalized replacement for `LessonProgress.completedResourceIds[]`.

| Column | Type | Constraints |
|---|---|---|
| `lesson_progress_id` | `UUID` | `NOT NULL` |
| `topic_id` | `UUID` | `NOT NULL` |
| `resource_id` | `UUID` | `NOT NULL` |
| `completed_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` |

### Constraints & Indexes
- `PRIMARY KEY (lesson_progress_id, resource_id)`
- `fk_lrc_progress_topic`: `FOREIGN KEY (lesson_progress_id, topic_id) REFERENCES lesson_progress(id, topic_id) ON DELETE CASCADE`
- `fk_lrc_resource_topic`: `FOREIGN KEY (resource_id, topic_id) REFERENCES resources(id, topic_id) ON DELETE CASCADE`
- Index: `idx_lrc_resource_id (resource_id)`

### Behavioral Guarantees
- Prevents cross-topic resource completion spoofing or corruption at the relational layer.
- Deleting a `Resource` cascades cleanly to `lesson_resource_completions`, preserving `completedResourceIds[]` accuracy for topic completion checks without leaving stale IDs.
- API and GraphQL `completedResourceIds` continue returning ordered external ID strings (`resource.legacy_mongo_id || resource.id`).
