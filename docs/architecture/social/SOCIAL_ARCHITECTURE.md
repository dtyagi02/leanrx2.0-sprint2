# LearnX Social System — Architecture Design

**Phase:** Social Phase 1.1 (Architecture Corrections — Design Only)  
**Verified Baseline:** LearnX LMS (`learnx-api/` Express 4 + PostgreSQL `pg` + `node-pg-migrate` `0001`–`0005` + Apollo Server 5; `learnx-mfe/` React 19 + Vite 7 Module Federation + Redux Toolkit)

---

## 1. Architectural Principles & Continuity

The social subsystem extends the existing **modular monolith** without introducing external infrastructure (no Redis, WebSockets, message brokers, microservices, or media/image upload pipelines):

1. **PostgreSQL as Sole Source of Truth:** All social data resides in PostgreSQL alongside existing LMS tables (`users`, `subjects`, `enrollments`) using `pg` parameterized SQL and `withPgTransaction()`.
2. **Existing Module Structure Reused:** Each new social domain follows the repository's established feature-module pattern (`*.routes.js`, `*.controller.js`, `*.service.js`, `*.repository.js`, `*.validation.js`, `*.mapper.js`, `*.constants.js`), with SQL restricted strictly to `*.repository.js`.
3. **Identifier Boundaries Preserved:**
   - **Internal PostgreSQL Joins & Foreign Keys:** Canonical PostgreSQL `UUID`s (`users.id`, `subjects.id`).
   - **Existing Entity API Parameters (`studentId`, `authorId`, `subjectId`):** Accept and return existing 24-character hex compatibility identifiers (`legacy_mongo_id || id`) validated via `assertObjectId()` / `validateObjectIdParam()`, resolved to canonical `UUID`s in the repository/service layer (`identityRepository.findByLegacyMongoId`, `subjectRepository.findByLegacyMongoId`).
   - **New Social Entity Identifiers (`postId`, `commentId`, `reportId`, `auditLogId`):** Native PostgreSQL `UUID` primary keys (`gen_random_uuid()`), validated strictly via `assertUuid()` (`src/utils/uuid.js`). Separate validators remain strictly separated (`objectId.js` vs. `uuid.js`).
4. **REST-First Social Endpoints & Strict Route Segregation:**
   - Student social participation runs under `/api/social/*`, strictly guarded by `requireAuth, requireRole('STUDENT')`.
   - Admin moderation runs under `/api/admin/moderation/*` (plus subject archival/purge under `/api/admin/subjects/*`), strictly guarded by `requireAuth, requireRole('ADMIN')`. Admins **cannot** call `/api/social/*` endpoints (`403 Insufficient permissions`).
   - Existing `POST /api/graphql` `studentWorkspace` query remains untouched for LMS workspace loading.
5. **Security Pipeline Reused:** All routes inherit `helmet()`, `cors({ credentials: true })`, `express.json({ limit: '100kb' })`, `cookieParser()`, `sanitizeRequest`, `verifyAllowedOrigin`, `requireAuth` (live PostgreSQL `tokenVersion` + `blocked` checks), `requireRole()`, and `ApiError` JSON responses (`{ timestamp, status, message, fieldErrors }`).

---

## 2. Backend Module Decomposition (`learnx-api/src/modules/`)

| Module / Enhancement | Directory | Owned Responsibilities | LMS Integration Points |
|---|---|---|---|
| **Identity Extension** *(existing module)* | `modules/identity/` | Extend `users` projection with `bio`, self-profile retrieval/update (`PATCH /me`), public student profile lookup, and keyset-paginated student discovery search (`role = 'STUDENT'`, `blocked = false`). | Reuses `users`, `requireAuth`, `identityRepository`, `profile.mapper.js`. |
| **Social Follows** | `modules/social-follows/` | One-way follow/unfollow mutations, follower/following keyset lists, follower/following counts, and `isFollowing` checks. | Joins `users(id)` and checks `blocked = false` & `role = 'STUDENT'`. |
| **Social Discussions** | `modules/social-discussions/` | `GENERAL` and `SUBJECT` posts, 1-level comments & replies, like/unlike, personalized feeds (`general`, `following`, `subject`, `author`), and search. | Enforces subject enrollment (`ENROLLED`, `IN_PROGRESS`, `COMPLETED`) and subject archive (`is_archived`) read-only rules via shared `assertSubjectDiscussionAccess()`. |
| **Social Moderation** | `modules/social-moderation/` | Student post/comment reporting, Admin moderation queue, hide/restore/remove actions, and immutable DB-enforced `moderation_audit_logs`. | Admin-only `requireRole('ADMIN')` bypasses enrollment gating for moderation review while recording `req.user.pgId` and target snapshots. |
| **Subject Lifecycle** *(existing `subjects` module extension)* | `modules/subjects/` | Add `PATCH /api/admin/subjects/:subjectId/archive` (Phase 3) and `POST /api/admin/subjects/:subjectId/purge` (Phase 7); guard existing `DELETE /api/subjects/:id` (`409 Conflict` when discussions exist). | Preserves LMS cascade tests for subjects with zero discussions while protecting discussion history via `ON DELETE RESTRICT`. |

---

## 3. High-Level Component & Request Flow

```mermaid
flowchart LR
  subgraph Client["learnx-mfe (Browser)"]
    Host["Host Shell (:5000)"]
    StudentMFE["Student MFE (:5002)<br/>Community, Subject Discussions, Profile"]
    AdminMFE["Admin MFE (:5001)<br/>Moderation Queue & Subject Archival"]
    Shared["packages/shared<br/>apiClient + socialService + moderationService"]
    Host --> StudentMFE
    Host --> AdminMFE
    StudentMFE --> Shared
    AdminMFE --> Shared
  end

  subgraph API["learnx-api (:8080 Express Modular Monolith)"]
    MW["Security Middleware<br/>Helmet / CORS / sanitizeRequest / verifyAllowedOrigin<br/>requireAuth (users.token_version + !blocked)"]
    RoleGuard["Strict Role Separation<br/>/api/social/* -> STUDENT only<br/>/api/admin/moderation/* -> ADMIN only"]
    EnrollGuard["Shared Subject Eligibility Gate<br/>enrollments(student_id, subject_id)<br/>status IN ('ENROLLED','IN_PROGRESS','COMPLETED')<br/>+ subjects.is_archived check on writes"]
    Services["Domain Services<br/>profile / follow / post / comment / like / feed / moderation"]
    Repos["PG Repositories<br/>Parameterized SQL + withPgTransaction"]
    PG[("PostgreSQL<br/>users, subjects (is_archived), enrollments<br/>+ student_follows, discussion_posts (ON DELETE RESTRICT),<br/>discussion_comments, discussion_post_likes,<br/>content_reports, moderation_audit_logs (immutable)")]

    Shared -->|"REST JSON + learnx_token cookie"| MW
    MW --> RoleGuard --> EnrollGuard --> Services --> Repos --> PG
  end
```

---

## 4. Integration Rules With Existing LMS Domains

1. **Users & Blocked Accounts (`users`):**
   - `requireAuth` (`src/middleware/authMiddleware.js`) executes on every protected social request and rejects `blocked = true` (`403`) or stale `tokenVersion` (`401`) before reaching any social controller.
   - Blocked students cannot read/write social endpoints, cannot be followed (`404`), and are excluded from student search, follower/following lists, and profile lookups (`404`).
   - `ADMIN` accounts are isolated from student social spaces (`403` on `/api/social/*`) and excluded from student profiles, search, and follows (`404`).
2. **Subjects, Archival & Enrollments (`subjects`, `enrollments`):**
   - `SUBJECT`-scoped group discussions reference `subjects.id` (`UUID`) with **`ON DELETE RESTRICT`** so deleting a subject can never silently cascade-destroy discussion history, comments, likes, reports, or moderation records.
   - **Safe Subject Archival:** When an Admin retires a subject that has discussion history, the Admin uses `PATCH /api/admin/subjects/:subjectId/archive` (`is_archived = TRUE`, `archived_at = NOW()`).
     - Archived subjects are excluded from public catalog discovery (`GET /api/subjects`) and reject new enrollments (`POST /api/enrollments` -> `409 Conflict`).
     - Existing LMS progress, quiz history, and enrollments remain preserved.
     - Enrolled students (`ENROLLED`, `IN_PROGRESS`, `COMPLETED`) retain **read-only** access to historical `SUBJECT` posts/comments and can still report abusive historical content (`POST /api/social/reports`), while new post/comment/like/edit/delete mutations on archived subject discussions return `409 Conflict`.
   - **Existing `DELETE /api/subjects/:id` Behavior:** Preserved identically for subjects that have **zero** `discussion_posts` (keeping all existing Phase 2–4 LMS cascade tests valid). If `discussion_posts` exist for that `subject_id`, `DELETE /api/subjects/:id` returns `409 Conflict` directing the Admin to archive the subject or invoke the explicit exceptional purge workflow (`POST /api/admin/subjects/:subjectId/purge`).
3. **Existing LMS Regression Isolation:**
   - Existing `studentWorkspace` GraphQL query (`POST /api/graphql`), `lesson_progress`, `quiz_attempts`, `adminRouter`, and `useLearnxData()` remain unmodified.
   - Social pages use a separate Redux slice (`socialSlice.js`) and dedicated services (`socialService.js`, `moderationService.js`).
