# Phase 3 — Enrollment Database Schema

## 1. Migration Artifact & Enum

- Migration file: [`0003_curriculum_and_enrollments.sql`](../../../learnx-api/src/database/migrations/0003_curriculum_and_enrollments.sql)
- Enum: `enrollment_status` (`'ENROLLED'`, `'IN_PROGRESS'`, `'COMPLETED'`)

---

## 2. Table: `enrollments`

| Column | PostgreSQL Type | Constraints | Notes |
|---|---|---|---|
| `id` | `UUID` | `PRIMARY KEY DEFAULT gen_random_uuid()` | PostgreSQL PK |
| `legacy_mongo_id` | `VARCHAR(24)` | `UNIQUE`, `CHECK (~ '^[0-9a-f]{24}$')` | Referenced by unmigrated MongoDB `LessonProgress.enrollmentId` |
| `student_id` | `UUID` | `NOT NULL REFERENCES users(id) ON DELETE CASCADE` | Resolves student ownership directly to PostgreSQL `users` |
| `subject_id` | `UUID` | `NOT NULL REFERENCES subjects(id) ON DELETE CASCADE` | Subject foreign key |
| `status` | `enrollment_status` | `NOT NULL DEFAULT 'ENROLLED'` | Updated cleanly by `progress.service.js` and `deleteTopicCascade` |
| `enrolled_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | |
| `completed_at` | `TIMESTAMPTZ` | `NULL` | Populated when all active subject topics are completed |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Auto-updated via `trg_enrollments_set_updated_at` |

### Unique Constraints & Indexes
- `CONSTRAINT uq_enrollments_student_subject UNIQUE (student_id, subject_id)`: prevents duplicate enrollments at the database level (`23505` -> `409 Conflict`).
- `idx_enrollments_student_status (student_id, status)`: optimizes student workspace / dashboard reads.
- `idx_enrollments_subject_status (subject_id, status)`: optimizes `aggregateCountsBySubject()` for `GET /api/admin/reports` and `GET /api/admin/subjects/:subjectId/enrollments`.

---

## 3. Repository & Service Behavior

- Repository: [`enrollment.repository.js`](../../../learnx-api/src/modules/enrollments/enrollment.repository.js)
- Queries join `users u` and `subjects s` in SQL so external compatibility IDs (`legacy_mongo_id`) and admin roster student profiles (`findBySubjectIdWithStudents`) load in one SQL statement without N+1 round-trips.
- `enrollStudent` executes duplicate check + insertion inside `withPgTransaction`, enforcing `ROLES.STUDENT` and `!student.blocked` on the authenticated `users` row.
