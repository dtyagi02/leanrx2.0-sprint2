# LearnX Social System — Authorization Matrix

All authorization rules below are enforced **on the backend (`learnx-api`)** before returning records or applying mutations. UI visibility is strictly advisory.

---

## 1. Core Identity, Role Segregation & Eligibility Rules

1. **Unauthenticated caller:** Rejected at `requireAuth` (`401 Unauthorized`).
2. **Revoked JWT (`tokenVersion` mismatch):** Rejected at `requireAuth` (`401 Unauthorized`), cookie cleared.
3. **Blocked student (`users.blocked = TRUE`):** Rejected at `requireAuth` (`403 Forbidden`, `"access denied from the admin"`), cookie cleared.
4. **Strict Route Segregation (`/api/social/*` vs `/api/admin/*`):**
   - **Every `/api/social/*` endpoint** requires `requireAuth, requireRole(ROLES.STUDENT)`. Admins calling any `/api/social/*` route receive `403 Insufficient permissions` and cannot use student social routes to inspect restricted subjects or bypass admin audit logging.
   - **Every `/api/admin/moderation/*` and `/api/admin/subjects/*` endpoint** requires `requireAuth, requireRole(ROLES.ADMIN)`. Students calling them receive `403 Insufficient permissions`.
5. **Subject Discussion Eligibility Rule (`assertSubjectDiscussionAccess`):**
   All subject-discussion queries and mutations enforce the exact same enrollment status predicate:
   ```sql
   SELECT 1
   FROM enrollments
   WHERE student_id = $studentPgId
     AND subject_id = $subjectPgId
     AND status IN ('ENROLLED', 'IN_PROGRESS', 'COMPLETED')
   ```
   - `ENROLLED`, `IN_PROGRESS`, and `COMPLETED` all grant equal read/write access (subject to `is_archived` write rules below).
   - Missing enrollment row → **not eligible** (`403 Forbidden` on subject-scoped endpoints; excluded in SQL from cross-subject feeds/search).

---

## 2. Deterministic Evaluation Order on Single-Resource Endpoints

All student-facing single-post / comment / like / report endpoints (`GET/PATCH/DELETE /api/social/posts/:postId`, `GET/POST /api/social/posts/:postId/comments`, `POST /api/social/comments/:commentId/replies`, `PATCH/DELETE /api/social/comments/:commentId`, `POST/DELETE /api/social/posts/:postId/likes`, `POST /api/social/reports`) execute checks in this exact sequence so non-enrolled users can never probe hidden, deleted, or moderated subject content:

1. **Auth & Role (`requireAuth` + `requireRole('STUDENT')`):** `401` if unauthenticated, `403` if blocked or `ADMIN`.
2. **Path/Body Validation (`assertUuid` / Zod):** `400` if malformed.
3. **Target Record Lookup (with parent post + subject archival flag):** `404` if nonexistent.
4. **Enrollment Check (when parent post `scope === 'SUBJECT'`):** Query `enrollments` for `(req.user.pgId, post.subject_id)` with `status IN ('ENROLLED', 'IN_PROGRESS', 'COMPLETED')`. If missing → **`403 Active enrollment in this subject is required`** *(evaluated BEFORE soft-delete/moderation visibility checks)*.
5. **Active Visibility Check:** If `deleted_at IS NOT NULL` or `moderation_status IN ('HIDDEN', 'REMOVED')` → **`404 Post not found` / `404 Comment not found`**.
6. **Subject Archive Check (Mutations Except Reporting):** For `POST /posts`, `PATCH/DELETE /posts/:postId`, `POST .../comments`, `PATCH/DELETE /comments/:commentId`, and `POST/DELETE .../likes`, if `post.scope === 'SUBJECT'` and `subject.is_archived === TRUE` → **`409 This subject is archived and discussions are read-only`**. *(Submitting a report via `POST /api/social/reports` against an active post/comment in an archived subject remains permitted (`201`).)*
7. **Ownership Check (`PATCH`/`DELETE` on posts/comments):** If `target.author_id !== req.user.pgId` → **`403 You can only modify your own content`**.

---

## 3. Complete Authorization Matrix

| Operation | Unauth | Blocked Student | Non-Enrolled Student | Enrolled Student (`ENROLLED` / `IN_PROGRESS` / `COMPLETED`) | Admin (`ADMIN`) |
|---|---|---|---|---|---|
| `GET / PATCH /api/social/profiles/me`, `/search`, `/profiles/:studentId` | `401` | `403` | `Yes` (`200`, active students only) | `Yes` (`200`) | `403` on `/api/social/*`; use `/api/admin/students` |
| `POST / DELETE /api/social/follows/:studentId`, `GET .../followers`, `.../following` | `401` | `403` | `Yes` (`200`, non-self active student) | `Yes` (`200`) | `403` on `/api/social/*` |
| View General community feed (`GET /posts?feed=general`) | `401` | `403` | `Yes` (`200`) | `Yes` (`200`) | `403` on `/api/social/*`; oversight via `/api/admin/moderation/*` |
| Create `GENERAL` post (`POST /posts`) | `401` | `403` | `Yes` (`201`) | `Yes` (`201`) | `403` (`requireRole('STUDENT')`) |
| View `Following` / `Author` / Search feeds | `401` | `403` | `GENERAL` + viewer's enrolled `SUBJECT` posts only (`200`) | `GENERAL` + viewer's enrolled `SUBJECT` posts only (`200`) | `403` on `/api/social/*` |
| View `SUBJECT` feed (`GET /posts?feed=subject`) | `401` | `403` | `403` | `200` (including archived subjects as read-only) | `403` on `/api/social/*`; moderation review via `/api/admin/moderation/*` |
| Create `SUBJECT` post (`POST /posts`) | `401` | `403` | `403` | `201` (`409` if `subject.is_archived`) | `403` |
| View single `SUBJECT` post & comments (`GET /posts/:id`, `GET .../comments`) | `401` | `403` | `403` | `200` (including archived subjects) | `403` on `/api/social/*`; inspect via `/api/admin/moderation/reports/:id` |
| Edit / soft-delete own `GENERAL` post or comment | `401` | `403` | `200` (`403` if not author) | `200` (`403` if not author) | `403` on `/api/social/*`; moderate via `/api/admin/moderation/*` |
| Edit / soft-delete own `SUBJECT` post or comment | `401` | `403` | `403` (even if past author later lost eligibility) | `200` (`403` if not author; `409` if `subject.is_archived`) | `403` on `/api/social/*`; moderate via `/api/admin/moderation/*` |
| Comment / 1-level reply / like / unlike on `GENERAL` post | `401` | `403` | `Yes` (`201` / `200`) | `Yes` (`201` / `200`) | `403` |
| Comment / 1-level reply / like / unlike on `SUBJECT` post | `401` | `403` | `403` | `201` / `200` (`409` if `subject.is_archived`) | `403` |
| Report active `GENERAL` post or comment (`POST /api/social/reports`) | `401` | `403` | `201` (`409` duplicate open) | `201` (`409` duplicate open) | `403` |
| Report active `SUBJECT` post or comment (`POST /api/social/reports`) | `401` | `403` | `403` | `201` (allowed even if `subject.is_archived`) | `403` |
| View moderation queue, reports, audit logs; Hide/Restore/Remove content (`/api/admin/moderation/*`) | `401` | `403` | `403` | `403` | `Yes` (`200`, bypasses enrollment) |
| Archive or purge subject (`/api/admin/subjects/:id/archive`, `/purge`) | `401` | `403` | `403` | `403` | `Yes` (`200`, atomic audit on purge) |

---

## 4. Anti-Leakage Verification Rules

- **Cross-Subject Feeds (`following`, `author`, `?q=` search):** Every SQL feed CTE explicitly filters `viewer_enrollments` with `WHERE student_id = $1 AND status IN ('ENROLLED', 'IN_PROGRESS', 'COMPLETED')`, guaranteeing restricted `SUBJECT` posts never appear in `items`, `commentsCount`, `likesCount`, `likedByMe`, `nextCursor`, or `hasNextPage`.
- **Profile Post Counts (`GET /api/social/profiles/:studentId`):** The public `postsCount` returned for another student counts only posts visible to the *viewer* (`GENERAL` posts + `SUBJECT` posts where the viewer holds an eligible enrollment), preventing a non-enrolled viewer from inferring hidden course participation through post count discrepancies.
- **Hidden / Removed / Deleted Content:** Excluded identically in feeds, counts, search, and direct reads (`404`).
- **Deleted Subjects vs Archived Subjects:** Subjects with discussions cannot be deleted via standard `DELETE /api/subjects/:id` (`409 Conflict`); archiving keeps `subjects` intact so historical posts remain cleanly scoped (`SUBJECT`) rather than converted into `GENERAL`.
