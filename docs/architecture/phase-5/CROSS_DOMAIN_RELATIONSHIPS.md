# Phase 5 — Cross-Domain Relationships & ID Format Analysis

---

## 1. Current Dual-Identifier Architecture

Every core PostgreSQL entity currently carries **two identifiers**:
1. **Internal Primary/Foreign Key (`id`):** PostgreSQL `UUID` (`DEFAULT gen_random_uuid()`), used for all relational FKs, SQL joins, row locks (`FOR UPDATE`), and internal ordering.
2. **External Compatibility ID (`legacy_mongo_id`):** Nullable unique `VARCHAR(24)` constrained by `~ '^[0-9a-f]{24}$'`, backfilled from MongoDB `_id` for migrated records or generated on PostgreSQL insert via `allocateTransitionalMongoId()`.

In addition, **quiz snapshot history** retains explicit immutable string references:
- `quiz_attempts.original_topic_id` (`VARCHAR(24)`), nullable `topic_id` (`UUID` FK `ON DELETE SET NULL`)
- `quiz_attempt_topic_scores.original_topic_id` (`VARCHAR(24)`), nullable `topic_id` (`UUID` FK `ON DELETE SET NULL`)
- `quiz_attempt_question_results.original_topic_id` & `original_question_id` (`VARCHAR(24)`), nullable `topic_id` & `question_id` (`UUID` FKs `ON DELETE SET NULL`)

---

## 2. Complete Cross-Entity Identifier Map (PostgreSQL Internal vs. External API Contract)

| Relationship / Claim | PostgreSQL Storage | Resolution Path Today | External API / Frontend Format | Required Compatibility During & After MongoDB Retirement |
|---|---|---|---|---|
| **JWT Session (`learnx_token`)** | `users.id` (UUID) + `users.legacy_mongo_id` (24-hex) | `issueAuthToken` emits `{ sub: legacyMongoId \|\| pgUserId, pgUserId, role, tokenVersion }`; `resolveUserFromJwtPayload` supports both `pgUserId` UUID and legacy `sub` ObjectId | `req.user.id` returns `legacyMongoId \|\| id` (24-hex); `req.user.pgId` returns UUID | Zero MongoDB runtime queries remain; `pgUserId` is already primary on new tokens, while `sub` remains 24-hex if external consumers compare IDs |
| **Curriculum Hierarchy** | `topics.subject_id` → `subjects.id`; `questions.(topic_id, subject_id)`; `resources.topic_id` (all UUIDs) | API inputs arrive as 24-hex strings → validated by `objectIdSchema` / `assertObjectId` → mapped via `findByLegacyMongoId` to UUIDs | Mappers (`toSubjectResponse`, `toTopicResponse`, etc.) emit `getExternalEntityId(...)` (`legacyMongoId \|\| id`) | Does **not** touch MongoDB at runtime; however `allocateTransitionalMongoId()` and `assertObjectId` currently import `mongoose` purely for hex generation/regex validation |
| **Enrollments & Progress** | `enrollments.(student_id, subject_id)`, `lesson_progress.(enrollment_id, student_id, subject_id, topic_id)`, `lesson_resource_completions.(lesson_progress_id, resource_id, topic_id)` (all composite UUID FKs) | `assertStudentEnrolled` resolves student + subject `legacy_mongo_id` → UUIDs; `recalculateEnrollmentStatus` operates on UUIDs | External `id`, `studentId`, `enrollmentId`, `subjectId`, `topicId`, `completedResourceIds[]` emit 24-hex compatibility strings | Purely PostgreSQL internal links; no MongoDB cross-domain joins remain |
| **Quiz Attempts & Snapshots** | `quiz_attempts.(student_id, subject_id)` (UUID FKs); `topic_id`, `question_id` (nullable UUID FKs); `original_topic_id`, `original_question_id` (`VARCHAR(24)`) | `submitQuizAttempt` grades against PG questions, writes UUID FKs + `original_*` compatibility strings; detached attempts resolve `topicLegacyMongoId \|\| originalTopicId \|\| topicId` | REST + GraphQL emit 24-hex compatibility IDs across `id`, `subjectId`, `topicId`, `questionResults[].questionId`, `topicScores[].topicId` | Historical detached snapshots depend on `original_topic_id` & `original_question_id` matching external IDs (`VARCHAR(24)` check constraint in `0004`) |

---

## 3. Critical Architectural Distinction: Removing MongoDB vs. Changing External API IDs

A critical conclusion of this audit is separating two independent concerns:

1. **Retiring the MongoDB Database & Mongoose Dependency (Safe, Zero-Breaking-Change):**
   - Because all cross-domain relationships already live inside PostgreSQL FKs, retiring MongoDB does **not** require changing external 24-hex API IDs immediately.
   - `allocateTransitionalMongoId()` (`crypto.randomBytes(12).toString('hex')` instead of `new mongoose.Types.ObjectId().toHexString()`) and `isValidObjectId()` (`/^[0-9a-f]{24}$/` hex check instead of `mongoose.Types.ObjectId.isValid`) can preserve exact 24-hex API compatibility **with zero Mongoose dependency** if desired!
2. **Optional Future UUID Cutover on External APIs (High-Blast-Radius Contract Change):**
   - Switching REST/GraphQL payloads from 24-hex `legacy_mongo_id` strings to PostgreSQL 36-char UUIDs affects route validators (`validateObjectIdParam`, `objectIdSchema`), `quiz_attempts.original_topic_id` / `original_question_id` (`VARCHAR(24)` + regex check `^[0-9a-f]{24}$`), pre-cutover JWT cookies (`sub` ObjectId), and frontend route/URL assumptions (`apiClient.js`, tests asserting 24-hex ObjectIds).
   - That optional ID-format cleanup should therefore happen **only after** MongoDB retirement is complete (never bundled into the MongoDB disconnect step).
