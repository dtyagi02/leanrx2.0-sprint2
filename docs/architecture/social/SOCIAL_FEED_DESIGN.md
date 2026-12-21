# LearnX Social System — Feed Query & Pagination Strategy

---

## 1. Pagination Strategy: Keyset (Cursor) Pagination

All social lists—feeds, comments, student discovery search, follower/following lists, moderation reports, and audit logs—use **keyset (cursor-based) pagination** rather than `OFFSET / LIMIT`:

- **Stability under concurrent inserts:** Anchoring on `(created_at, id)` or `(LOWER(username), id)` prevents duplicates or skipped rows when new posts, follows, registrations, or reports arrive between page requests.
- **Constant index seek:** Avoids linear `O(offset)` scans on deep pages by seeking directly on composite B-tree / partial indexes.
- **Zero count overhead:** Queries request `LIMIT + 1` rows; `hasNextPage = rows.length > limit`.

---

## 2. Master Endpoint Pagination Matrix

| Endpoint | Sort Order | Cursor JSON (`Base64url`) | SQL `WHERE` Cursor Predicate | Supporting Index | Concurrency Behavior |
|---|---|---|---|---|---|
| `GET /api/social/posts` (`general` / `following` / `subject` / `author`) | `p.created_at DESC, p.id DESC` | `{ "createdAt": "<ISO>", "id": "<postUuid>" }` | `(p.created_at, p.id) < ($createdAt::timestamptz, $id::uuid)` | `idx_posts_general_feed`, `idx_posts_subject_feed`, `idx_posts_author_feed` | New posts inserted above page 1 do not shift page 2 (`nextCursor` stays exact) |
| `GET /api/social/posts/:postId/comments` | `c.created_at ASC, c.id ASC` | `{ "createdAt": "<ISO>", "id": "<commentUuid>" }` | `(c.created_at, c.id) > ($createdAt::timestamptz, $id::uuid)` | `idx_comments_post_top_level` | New comments append strictly to the end; existing page boundaries never shift |
| `GET /api/social/follows/:studentId/followers` | `sf.created_at DESC, sf.follower_id DESC` | `{ "createdAt": "<ISO>", "id": "<followerUuid>" }` | `(sf.created_at, sf.follower_id) < ($createdAt::timestamptz, $id::uuid)` | `idx_student_follows_following_created` | Concurrent new followers appear cleanly on fresh page 1 without duplicating page 2 |
| `GET /api/social/follows/:studentId/following` | `sf.created_at DESC, sf.following_id DESC` | `{ "createdAt": "<ISO>", "id": "<followingUuid>" }` | `(sf.created_at, sf.following_id) < ($createdAt::timestamptz, $id::uuid)` | `idx_student_follows_follower_created` | Same deterministic guarantee |
| `GET /api/social/profiles/search` | `LOWER(u.username) ASC, u.id ASC` | `{ "sortKey": "<lowerUsername>", "id": "<userUuid>" }` | `(LOWER(u.username), u.id) > ($sortKey::text, $id::uuid)` | `idx_users_active_students_search_keyset` | Deterministic even when multiple users register concurrently (unique lowercase username + UUID tie-breaker) |
| `GET /api/admin/moderation/reports` | `r.created_at DESC, r.id DESC` | `{ "createdAt": "<ISO>", "id": "<reportUuid>" }` | `(r.created_at, r.id) < ($createdAt::timestamptz, $id::uuid)` | `idx_reports_status_created`, `idx_reports_all_created` | New incoming reports never cause queue items on page 2 to repeat |
| `GET /api/admin/moderation/audit-logs` | `a.created_at DESC, a.id DESC` | `{ "createdAt": "<ISO>", "id": "<auditUuid>" }` | `(a.created_at, a.id) < ($createdAt::timestamptz, $id::uuid)` | `idx_mod_audit_created` | Append-only inserts never shift older audit pages |

Malformed cursors (`decodeCursor()` validation) always reject with `400 Invalid pagination cursor`.

---

## 3. Eliminating N+1 Queries & Enforcing Enrollment Eligibility in SQL

Every feed query enforces the explicit enrollment eligibility rule (`status IN ('ENROLLED', 'IN_PROGRESS', 'COMPLETED')`) inside `viewer_enrollments` **before** `LIMIT + 1`, ensuring restricted `SUBJECT` posts can never affect `items`, `commentsCount`, `likesCount`, `likedByMe`, `hasNextPage`, or `nextCursor`:

```sql
WITH viewer_enrollments AS (
  SELECT subject_id
  FROM enrollments
  WHERE student_id = $1
    AND status IN ('ENROLLED', 'IN_PROGRESS', 'COMPLETED')
),
page_posts AS (
  SELECT
    p.id,
    p.author_id,
    p.scope,
    p.subject_id,
    p.title,
    p.body,
    p.created_at,
    p.updated_at
  FROM discussion_posts p
  WHERE p.deleted_at IS NULL
    AND p.moderation_status = 'ACTIVE'
    -- Feed mode predicate (general | following | subject | author + optional search)
    AND (
      p.scope = 'GENERAL'
      OR EXISTS (SELECT 1 FROM viewer_enrollments ve WHERE ve.subject_id = p.subject_id)
    )
    AND (
      $cursorCreatedAt::timestamptz IS NULL
      OR (p.created_at, p.id) < ($cursorCreatedAt::timestamptz, $cursorId::uuid)
    )
  ORDER BY p.created_at DESC, p.id DESC
  LIMIT $limitPlusOne
)
SELECT
  pp.*,
  u.legacy_mongo_id AS author_legacy_mongo_id,
  u.username AS author_username,
  u.name AS author_name,
  u.blocked AS author_blocked,
  s.legacy_mongo_id AS subject_legacy_mongo_id,
  s.name AS subject_name,
  s.is_archived AS subject_is_archived,
  COALESCE(lc.likes_count, 0)::int AS likes_count,
  COALESCE(cc.comments_count, 0)::int AS comments_count,
  EXISTS (
    SELECT 1 FROM post_likes pl
    WHERE pl.post_id = pp.id AND pl.user_id = $1
  ) AS liked_by_me
FROM page_posts pp
LEFT JOIN users u ON u.id = pp.author_id
LEFT JOIN subjects s ON s.id = pp.subject_id
LEFT JOIN LATERAL (
  SELECT COUNT(*) AS likes_count
  FROM post_likes pl
  WHERE pl.post_id = pp.id
) lc ON TRUE
LEFT JOIN LATERAL (
  SELECT COUNT(*) AS comments_count
  FROM discussion_comments c
  WHERE c.post_id = pp.id
    AND c.deleted_at IS NULL
    AND c.moderation_status = 'ACTIVE'
) cc ON TRUE
ORDER BY pp.created_at DESC, pp.id DESC;
```

- **Zero N+1:** Author, subject (`isArchived`), `likesCount`, `commentsCount`, and `likedByMe` resolve in **1 SQL query** over at most `limit + 1` rows.
- **No Metadata Leakage:** Profile `postsCount` (`GET /api/social/profiles/:studentId`) uses the exact same `viewer_enrollments` predicate (`p.scope = 'GENERAL' OR EXISTS (...)` with `status IN ('ENROLLED', 'IN_PROGRESS', 'COMPLETED')`).

---

## 4. Feed Mode Predicates & Profile Search Query

- **`feed=general`:** `p.scope = 'GENERAL'`
- **`feed=following`:** `EXISTS (SELECT 1 FROM student_follows sf WHERE sf.follower_id = $1 AND sf.following_id = p.author_id)` *(restricted automatically by `viewer_enrollments` above)*
- **`feed=subject`:** Pre-checked for subject existence (`404`) + caller eligible enrollment (`403`), then `p.scope = 'SUBJECT' AND p.subject_id = $subjectPgId`
- **`feed=author`:** Pre-checked for active target `STUDENT` (`404`), then `p.author_id = $targetAuthorPgId` *(restricted automatically by `viewer_enrollments` above)*
- **`?q=` Search:** `AND (p.title ILIKE $likePattern OR p.body ILIKE $likePattern)` using `escapeSqlLikePattern()` inside `page_posts`.
- **`GET /api/social/profiles/search`:**
  ```sql
  SELECT
    u.id, u.legacy_mongo_id, u.username, u.name, u.bio,
    EXISTS (
      SELECT 1 FROM student_follows sf
      WHERE sf.follower_id = $1 AND sf.following_id = u.id
    ) AS is_following
  FROM users u
  WHERE u.role = 'STUDENT'
    AND u.blocked = FALSE
    AND (
      $likePattern::text IS NULL
      OR u.username ILIKE $likePattern
      OR u.name ILIKE $likePattern
    )
    AND (
      $cursorSortKey::text IS NULL
      OR (LOWER(u.username), u.id) > ($cursorSortKey::text, $cursorId::uuid)
    )
  ORDER BY LOWER(u.username) ASC, u.id ASC
  LIMIT $limitPlusOne;
  ```

---

## 5. Two-Query Comment Thread Retrieval (Zero N+1)

1. **Query 1:** `LIMIT + 1` top-level comments (`parent_comment_id IS NULL`) matching `idx_comments_post_top_level`, preserving deleted/moderated parents only when an active reply exists (`EXISTS (SELECT 1 FROM discussion_comments r WHERE r.parent_comment_id = c.id AND r.deleted_at IS NULL AND r.moderation_status = 'ACTIVE')`).
2. **Query 2:** Single batched query (`WHERE c.parent_comment_id = ANY($1::uuid[]) AND c.deleted_at IS NULL AND c.moderation_status = 'ACTIVE' ORDER BY c.created_at ASC, c.id ASC`) hydrating all replies for the page.
