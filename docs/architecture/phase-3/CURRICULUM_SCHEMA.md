# Phase 3 — Curriculum Database Schema

## 1. Migration Artifact

- Migration file: [`0003_curriculum_and_enrollments.sql`](../../../learnx-api/src/database/migrations/0003_curriculum_and_enrollments.sql)
- Enums created:
  - `difficulty_level`: `'Beginner'`, `'Intermediate'`, `'Advanced'`
  - `question_difficulty`: `'Easy'`, `'Medium'`, `'Hard'`
  - `resource_type`: `'Article'`, `'Video'`, `'Documentation'`, `'PDF'`, `'External Link'`

---

## 2. Tables

### `subjects`
| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `UUID` | `PRIMARY KEY DEFAULT gen_random_uuid()` | PostgreSQL PK |
| `legacy_mongo_id` | `VARCHAR(24)` | `UNIQUE`, `CHECK (~ '^[0-9a-f]{24}$')` | ObjectId compatibility bridge |
| `name` | `VARCHAR(150)` | `NOT NULL`, CI unique index `uq_subjects_name_ci` on `LOWER(name)` | |
| `description` | `VARCHAR(1000)` | `NOT NULL DEFAULT ''` | |
| `image` | `TEXT` | `NULL` | `http://`/`https://` validated at API layer |
| `difficulty` | `difficulty_level` | `NULL` | |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Auto-updated via `trg_subjects_set_updated_at` |

### `topics`
| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `UUID` | `PRIMARY KEY DEFAULT gen_random_uuid()` | PostgreSQL PK |
| `legacy_mongo_id` | `VARCHAR(24)` | `UNIQUE`, 24-hex CHECK | ObjectId compatibility bridge |
| `subject_id` | `UUID` | `NOT NULL REFERENCES subjects(id) ON DELETE CASCADE` | |
| `name` | `VARCHAR(150)` | `NOT NULL`, `uq_topics_subject_name_ci (subject_id, LOWER(name))` | |
| `description` | `VARCHAR(1000)` | `NOT NULL DEFAULT ''` | |
| `order_index` | `INTEGER` | `NOT NULL DEFAULT 1 CHECK (order_index >= 0)` | Maps to REST/GraphQL `order` |
| `difficulty` | `difficulty_level` | `NULL` | |
| `estimated_minutes` | `INTEGER` | `NULL CHECK (estimated_minutes BETWEEN 1 AND 1440)` | |
| `prerequisites` | `VARCHAR(500)` | `NULL` | Preserves human-readable API string (`'None'` etc.) alongside `topic_prerequisites` |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Auto-updated via trigger |

Unique composite key `uq_topics_id_subject UNIQUE (id, subject_id)` allows `questions` to enforce cross-subject integrity in SQL.

### `topic_prerequisites`
| Column | Type | Constraints |
|---|---|---|
| `topic_id` | `UUID` | `PK, FK -> topics(id) ON DELETE CASCADE` |
| `prerequisite_topic_id` | `UUID` | `PK, FK -> topics(id) ON DELETE CASCADE, CHECK (topic_id <> prerequisite_topic_id)` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` |

Synchronized automatically on `topicRepository.createTopic`, `topicRepository.updateById`, and `migrateCurriculumAndEnrollments`.

### `questions`
| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `UUID` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `legacy_mongo_id` | `VARCHAR(24)` | `UNIQUE`, 24-hex CHECK | Preserves historical `QuizAttempt.questionResults[].questionId` |
| `subject_id` | `UUID` | `NOT NULL REFERENCES subjects(id) ON DELETE CASCADE` | |
| `topic_id` | `UUID` | `NOT NULL` | Composite FK `(topic_id, subject_id) -> topics(id, subject_id) ON DELETE CASCADE` |
| `question` | `VARCHAR(1000)` | `NOT NULL` | |
| `options` | `TEXT[]` | `NOT NULL CHECK (cardinality(options) = 4)` | Exactly 4 options |
| `correct_answer` | `SMALLINT` | `NOT NULL CHECK (correct_answer BETWEEN 0 AND 3)` | Selected only for `ADMIN` & server grading |
| `explanation` | `VARCHAR(1000)` | `NOT NULL DEFAULT ''` | Selected only for `ADMIN` & graded attempts |
| `difficulty` | `question_difficulty` | `NULL` | |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | |

### `resources`
| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `UUID` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `legacy_mongo_id` | `VARCHAR(24)` | `UNIQUE`, 24-hex CHECK | Referenced by MongoDB `LessonProgress.completedResourceIds[]` |
| `topic_id` | `UUID` | `NOT NULL REFERENCES topics(id) ON DELETE CASCADE` | |
| `title` | `VARCHAR(200)` | `NOT NULL`, `uq_resources_topic_title_ci (topic_id, LOWER(title))` | |
| `description` | `VARCHAR(1000)` | `NOT NULL DEFAULT ''` | |
| `type` | `resource_type` | `NULL` | |
| `url` | `VARCHAR(2000)` | `NOT NULL` | |
| `estimated_minutes` | `INTEGER` | `NULL CHECK (estimated_minutes BETWEEN 1 AND 1440)` | |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | |

---

## 3. Visibility & Security Semantics

- `subjects` browse catalog (`GET /api/subjects`, `GET /api/subjects/:id`) is public (no `published` boolean flag exists on the LearnX `Subject` schema).
- `topics`, `questions`, and `resources` remain gated behind `requireAuth` and active `Enrollment` for `STUDENT` users (`requireEnrollmentFor`).
- `questions.correct_answer` and `questions.explanation` are excluded from SQL `SELECT` lists whenever `includeAnswerFields === false`, and stripped defensively in `serializeQuestionForRole`.
