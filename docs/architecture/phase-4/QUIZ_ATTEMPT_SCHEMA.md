# Phase 4 — Quiz Attempt Relational Schema & Snapshot Immutability

**Migration:** `learnx-api/src/database/migrations/0004_learning_progress_and_quiz_attempts.sql`  
**Mapper & Repository:** `learnx-api/src/modules/quizzes/quizAttempt.mapper.js`, `learnx-api/src/modules/quizzes/quizAttempt.repository.js`

---

## 1. Tables

### 1.1 Enum `quiz_type`
`CREATE TYPE quiz_type AS ENUM ('SUBJECT', 'TOPIC');`

### 1.2 `quiz_attempts`

| Column | Type | Constraints |
|---|---|---|
| `id` | `UUID` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `legacy_mongo_id` | `VARCHAR(24)` | `UNIQUE`, 24-char lowercase hex check |
| `student_id` | `UUID` | `NOT NULL REFERENCES users(id) ON DELETE CASCADE` |
| `subject_id` | `UUID` | `NOT NULL REFERENCES subjects(id) ON DELETE CASCADE` |
| `topic_id` | `UUID` | Nullable, composite FK `fk_qa_topic_subject` (`topic_id, subject_id`) `ON DELETE SET NULL (topic_id)` |
| `original_topic_id` | `VARCHAR(24)` | Nullable, 24-char lowercase hex check; immutable legacy/external reference |
| `quiz_type` | `quiz_type` | `NOT NULL` |
| `score` | `SMALLINT` | `NOT NULL CHECK (score BETWEEN 0 AND 100)` |
| `total` | `INTEGER` | `NOT NULL CHECK (total >= 1)` |
| `correct_count` | `INTEGER` | `NOT NULL CHECK (correct_count >= 0)` |
| `incorrect_count` | `INTEGER` | `NOT NULL CHECK (incorrect_count >= 0)` |
| `attempted_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` |
| `created_at` / `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` |

- Check constraint `chk_qa_type_topic_consistency` ensures `'SUBJECT'` attempts have `topic_id IS NULL AND original_topic_id IS NULL`, while `'TOPIC'` attempts always retain `original_topic_id IS NOT NULL` even if `topic_id` later becomes `NULL`.
- `uq_quiz_attempts_id_subject UNIQUE (id, subject_id)` supports composite child FKs.

### 1.3 `quiz_attempt_topic_scores`

| Column | Type | Constraints |
|---|---|---|
| `id` | `UUID` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `attempt_id` | `UUID` | `NOT NULL` |
| `subject_id` | `UUID` | `NOT NULL` |
| `topic_id` | `UUID` | Nullable; composite FK `(topic_id, subject_id) ON DELETE SET NULL (topic_id)` |
| `original_topic_id` | `VARCHAR(24)` | `NOT NULL`, 24-char hex check |
| `correct` | `INTEGER` | `NOT NULL CHECK (correct >= 0)` |
| `total` | `INTEGER` | `NOT NULL CHECK (total >= 1)` |
| `score` | `SMALLINT` | `NOT NULL CHECK (score BETWEEN 0 AND 100)` |
| `position` | `INTEGER` | `NOT NULL DEFAULT 0 CHECK (position >= 0)` |

- Composite FK `fk_qats_attempt_subject`: `(attempt_id, subject_id) REFERENCES quiz_attempts(id, subject_id) ON DELETE CASCADE`.

### 1.4 `quiz_attempt_question_results`

| Column | Type | Constraints |
|---|---|---|
| `id` | `UUID` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `attempt_id` | `UUID` | `NOT NULL` |
| `question_id` | `UUID` | Nullable; composite FK `(question_id, subject_id) ON DELETE SET NULL (question_id)` |
| `original_question_id` | `VARCHAR(24)` | `NOT NULL`, 24-char hex check |
| `subject_id` | `UUID` | `NOT NULL` |
| `topic_id` | `UUID` | Nullable; composite FK `(topic_id, subject_id) ON DELETE SET NULL (topic_id)` |
| `original_topic_id` | `VARCHAR(24)` | `NOT NULL`, 24-char hex check |
| `question_text` | `TEXT` | Nullable historical question snapshot |
| `options` | `TEXT[]` | Nullable (`options IS NULL OR cardinality(options) = 4`) |
| `selected_answer` | `SMALLINT` | `NOT NULL CHECK (selected_answer BETWEEN -1 AND 3)` |
| `correct_answer` | `SMALLINT` | `NOT NULL CHECK (correct_answer BETWEEN 0 AND 3)` |
| `is_correct` | `BOOLEAN` | `NOT NULL` |
| `explanation` | `VARCHAR(1000)` | `NOT NULL DEFAULT ''` |
| `position` | `INTEGER` | `NOT NULL DEFAULT 0 CHECK (position >= 0)` |

---

## 2. Database Immutability, Delete Protection & Cascade Semantics

1. **DB-Level Write Protection Triggers (`0004` + `0005_quiz_immutability_and_delete_hardening.sql`):**
   - `trg_quiz_attempts_immutable` (`prevent_quiz_attempts_mutation()`)
   - `trg_quiz_attempt_topic_scores_immutable` (`prevent_quiz_attempt_topic_scores_mutation()`)
   - `trg_quiz_attempt_question_results_immutable` (`prevent_quiz_attempt_question_results_mutation()`)
   - All three `BEFORE UPDATE` triggers reject any update altering snapshot values (`score`, `question_text`, `options`, `selected_answer`, `correct_answer`, `is_correct`, `explanation`, `original_*`, `attempted_at`, etc.), allowing **only** FK `ON DELETE SET NULL` pointer cleanup when the referenced parent row (`topics` or `questions`) **no longer exists** (`NOT EXISTS (SELECT 1 FROM topics WHERE id = OLD.topic_id)` / `NOT EXISTS (SELECT 1 FROM questions WHERE id = OLD.question_id)`). Direct SQL updates attempting to manually set `topic_id = NULL` or `question_id = NULL` while the parent record still exists are rejected without relying on fragile `pg_trigger_depth()` checks.
2. **DB-Level Arbitrary Delete Protection (`0005_quiz_immutability_and_delete_hardening.sql`):**
   - `trg_quiz_attempts_no_arbitrary_delete` (`prevent_quiz_attempts_delete()`): Rejects direct `DELETE FROM quiz_attempts` whenever both the parent `subjects` row and `users` row still exist, while permitting intentional `subjects(id) ON DELETE CASCADE` (or `users(id) ON DELETE CASCADE`) cleanup after the parent row has been deleted.
   - `trg_quiz_attempt_topic_scores_no_arbitrary_delete` & `trg_quiz_attempt_question_results_no_arbitrary_delete`: Reject independent `DELETE` on snapshot child tables while the parent `quiz_attempts` row still exists, while permitting parent-child `ON DELETE CASCADE`.
3. **Database Privilege Boundary (Defense in Depth):**
   - Development and automated tests connect via PostgreSQL superuser/owner (`PGUSER`), so triggers operate regardless of caller privileges. In hardened production deployments, run runtime API traffic under a non-owner least-privilege application role with `SELECT, INSERT` only on `quiz_attempts`, `quiz_attempt_topic_scores`, and `quiz_attempt_question_results` (revoking direct `UPDATE`, `DELETE`, and `TRUNCATE`, which remain restricted to migration/cascade ownership).
4. **Topic & Question Deletion vs. Intentional Subject Deletion:**
   - Deleting a topic or question sets `topic_id`/`question_id` to `NULL` while preserving `original_topic_id`, `original_question_id`, `question_text`, `options`, answers, and explanations for historical review.
   - Deleting an entire subject (`subjects(id) ON DELETE CASCADE`) intentionally removes historical quiz attempts and child snapshot rows belonging to that subject, matching pre-Phase-4 semantics.
