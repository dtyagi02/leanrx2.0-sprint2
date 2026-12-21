# Phase 4 — Transaction, Locking & Concurrency Design

**Transaction Wrapper:** `learnx-api/src/utils/postgresTransaction.js` (`withPgTransaction`)  
**Modified Services:** `progress.service.js`, `quizAttempt.service.js`, `topic.service.js`, `subject.service.js`

---

## 1. Replacing MongoDB Distributed Guards with PostgreSQL ACID Transactions

In Phases 1–3, `LessonProgress` and `QuizAttempt` resided in MongoDB while `Enrollment` resided in PostgreSQL. That cross-database split relied on MongoDB replica-set sessions (`withDatabaseTransaction`) and returned HTTP 503 when MongoDB ran in standalone mode.

With `LessonProgress` and `QuizAttempt` migrated into PostgreSQL alongside `Users`, `Subjects`, `Topics`, `Questions`, `Resources`, and `Enrollments`, every learning progress update, quiz submission, and cascade operation now commits or rolls back atomically inside a single PostgreSQL `withPgTransaction` boundary—even if MongoDB is running in standalone mode.

---

## 2. Canonical Lock Ordering (Deadlock Prevention)

Both `progress.service.js` (`completeResource`, `completeTopic`) and `quizAttempt.service.js` (`submitQuizAttempt`) follow a strict deterministic locking hierarchy inside `withPgTransaction`:

1. **Parent Enrollment Lock First:**
   - `enrollmentRepository.lockByIdForUpdate(enrollment.pgId, { executor: client })` executes `SELECT id FROM enrollments WHERE id = $1 FOR UPDATE` and reloads the authoritative locked enrollment row (`completedAt`, `status`, `updatedAt`), syncing the caller's enrollment wrapper immediately after lock acquisition.
2. **Child Topic Progress Locks Second (Sorted Order):**
   - `progressRepository.upsertAndLockForTopic(...)` inserts/updates `lesson_progress` via `ON CONFLICT (student_id, topic_id) DO UPDATE` and locks the row (`FOR UPDATE`).
   - For multi-topic `SUBJECT` quizzes, `affectedTopicIds` are sorted ascending by topic UUID (`Array.from(...).sort()`) before locking each `lesson_progress` row so concurrent `completeResource` and `submitQuizAttempt` transactions can never invert lock order (`enrollment -> topic A -> topic B`).
3. **Tail Enrollment Recalculation (Post-Lock Authoritative State):**
   - After topic updates succeed inside the same transaction, `recalculateEnrollmentStatus({ ..., executor: client })` sequentially reads `topics`, `lesson_progress`, and the current `enrollments` row on the active transaction client (`executor`), deriving `COMPLETED` vs. `IN_PROGRESS` and setting `nextCompletedAt = currentEnrollmentRow.completedAt || new Date()`.
   - Because `completedAt` comes from the locked post-wait row (never a stale pre-lock object), repeated or concurrent completion requests preserve the original `completedAt` timestamp cleanly, while reopening a completed enrollment (e.g., adding and accessing a new topic) resets `completedAt = null` until re-completed.

```mermaid
sequenceDiagram
    participant API as Express Controller
    participant TX as withPgTransaction
    participant ENR as enrollments (FOR UPDATE)
    participant LP as lesson_progress (sorted FOR UPDATE)
    participant QA as quiz_attempts (+ child snapshots)

    API->>TX: BEGIN
    TX->>ENR: lockByIdForUpdate(enrollmentId)
    TX->>QA: createAttempt(...) [immutable append]
    loop Sorted topic UUIDs ASC
        TX->>LP: upsertAndLockForTopic(studentId, topicId)
        TX->>LP: updateTopicState(...)
    end
    TX->>ENR: recalculateEnrollmentStatus(...)
    TX-->>API: COMMIT (or ROLLBACK on any error)
```

---

## 3. Concurrency Safety Guarantees

- **Parallel Resource Completions (`Promise.all` on `completeResource`):**
  - Parent `enrollments` row lock serializes concurrent updates for the same `(student, enrollment)`, preventing lost resource additions (`ON CONFLICT DO NOTHING` on `lesson_resource_completions`) and stale topic/enrollment completion status overwrites.
- **Parallel Quiz Submissions & Progress Integration:**
  - `best_quiz_score`, `last_quiz_score`, `quiz_passed`, and `completed` reflect monotonic server-computed progress under row-level locks while storing both `quiz_attempts` snapshots cleanly.
- **Rollback Verification:**
  - Simulated failures on `progressRepository.updateTopicState` (after `quizAttemptRepository.createAttempt`), `enrollmentRepository.updateStatusById` (after `lesson_progress` writes), and topic cascade recalculation all roll back the entire PostgreSQL transaction with zero partial rows committed.
