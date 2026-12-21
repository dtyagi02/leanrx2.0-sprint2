# LearnX Social System — Frontend Architecture Design

All social UI integrates cleanly into `learnx-mfe/` (`host`, `student`, `admin`, and `packages/shared`) using existing `Shell`, `Card`, `Modal`, `Badge`, `EmptyState`, `ApiErrorState`, `Skeleton`, and `apiClient.js`.

---

## 1. Navigation & Routing Integration

### 1.1 `packages/shared/src/components/navConfig.js`
- **`studentNavItems` additions:** `{ label: 'Community', to: '/student/community', icon: MessageSquare }`, `{ label: 'Profile', to: '/student/profile', icon: User }`
- **`adminNavItems` additions:** `{ label: 'Moderation', to: '/admin/moderation', icon: ShieldAlert }`

### 1.2 Student MFE Routes (`apps/student/src/StudentApp.jsx`)
| Route Path | Page Component | Purpose |
|---|---|---|
| `/student/community` | `CommunityFeedPage.jsx` | General & Following tabs, submit-only post search (Enter / Search / Clear, scoped per tab), composer (`General`), `FeedPagination` |
| `/student/subjects/:subjectId/discussions` | `SubjectDiscussionsPage.jsx` | Enrolled subject group discussions (`403` -> Enrollment required CTA; archived subject -> read-only notice), `FeedPagination` |
| `/student/posts/:postId` | `PostDetailPage.jsx` | Single post view, likes, 1-level comments & replies, edit/delete, report modal |
| `/student/profile` | `StudentProfilePage.jsx` | Own profile view/edit (`name`, `bio`, immutable `username`), viewer-scoped `postsCount` & `Your Posts` feed, `Find Students` discovery |
| `/student/profile/:studentId` | `StudentProfilePage.jsx` | Peer student profile view, follow/unfollow toggle, viewer-scoped author `Posts` feed (`Find Students` hidden) |
| `/student/profile/:studentId/followers` & `/following` | `FollowConnectionsPage.jsx` | Keyset-paginated followers/following list (`{ createdAt, id }`) |

*(Shortcut in `SubjectTopicsPage.jsx`: enrolled students see a "Course Discussions" link to `/student/subjects/${subjectId}/discussions`.)*

### 1.3 Admin MFE Integrations (`apps/admin/src/`)
- **`/admin/moderation` (`ModerationQueuePage.jsx`):** Report queue filters (`PENDING`, `UNDER_REVIEW`, `RESOLVED_ACTION_TAKEN`, `DISMISSED`), detail drawer/modal, Hide/Restore/Remove/Dismiss actions, and immutable audit log viewer (`GET /api/admin/moderation/audit-logs`).
- **`SubjectsPage.jsx` Subject Archival UI:** Adds `Archive` / `Unarchive` action (`PATCH /api/admin/subjects/:id/archive`); when `DELETE /api/subjects/:id` returns `409 Conflict` (subject has discussion history), surfaces an inline prompt offering **Archive Subject** instead.

---

## 2. Reusable Component Breakdown

- **`apps/student/src/components/social/`**
  - `PostCard.jsx` — Author link, scope/archive `Badge`, timestamp, escaped title/body, edit/delete controls (hidden when `subject.isArchived`), `LikeButton`, comment counter, `ReportDialog` trigger (available even when archived).
  - `PostComposer.jsx` — Controlled form (`title` 1–180, `body` 1–4000) with Zod-aligned client validation and inline API errors; disabled when `subject.isArchived`.
  - `CommentSection.jsx`, `CommentItem.jsx`, `ReplyList.jsx`, `EditableCommentBody.jsx` — Ascending top-level comments (`Load more comments`), reply input hidden when depth is `1` (`!canReply`) or `subject.isArchived`, sanitized `[deleted]` display for deleted parents with active replies, optimistic edit/delete rollback in `socialSlice.js`.
  - `LikeButton.jsx` — Accessible `aria-pressed` control + optimistic rollback (disabled when `subject.isArchived`).
  - `FollowButton.jsx` — `Follow` / `Following` accessible toggle + optimistic rollback.
  - `StudentProfileHeader.jsx` — Name, `@username`, bio, counters, `Edit Profile` modal (`name`, `bio`).
  - `FeedPagination.jsx` — Reusable `Load more` cursor pagination (`hasNextPage`, disabled `loadingMore`, inline `appendError` retry without clearing loaded items).
  - `ReportDialog.jsx` — Reuses shared `Modal.jsx` (Radix Dialog).

---

## 3. State Management Boundaries

| Data / Concern | Owner | Rationale |
|---|---|---|
| Existing LMS data (`subjects`, `enrollments`, `topics`, `questions`, `resources`, `progress`, `attempts`, `analytics`) | `studentDataSlice.js` | Untouched; keeps LMS GraphQL workspace fast and isolated. |
| Social Feeds (`feedsByKey`), Cached Viewer Profiles (`profilesByKey`), Active Post & Comments (`commentsByPostId`), Optimistic Comment Edits/Deletes & Post Likes | `socialSlice.js` | Shares post, viewer-scoped profile `postsCount`, comment count, optimistic comment edit/delete, and post like/unlike rollback state cleanly across feeds and `PostDetailPage.jsx`; cleared via `resetSocialData()` whenever `user.id`/`role` changes. |
| Draft inputs, reply/edit boxes, search input, report dialog, Admin moderation queue & audit logs | Local `useState` | Ephemeral UI and Admin workflows stay isolated from Student Redux state. |
| HTTP transport & session revocation | `socialService.js` & `moderationService.js` | Built atop `apiClient.request()` (`credentials: 'include'`, `learnx:unauthorized` on `401` / blocked `403`, `ApiError` error extraction). |

### Optimistic Updates, Rollback & Cache Invalidation
1. **Like / Unlike (`togglePostLikeThunk`):** Optimistically flips `likedByMe` / `likesCount` across matching entries in `feedsByKey` + `activePost`; reconciles exact server response or rolls back snapshot on `4xx`/`5xx`/`409`.
2. **Follow / Unfollow:** Optimistically updates `isFollowing` / `followersCount` / viewer `followingCount`; rolls back on error; marks `following` feeds stale (`needsRefresh: true`).
3. **Post Create / Soft Delete & Profile `postsCount` Synchronization:** Server-confirmed (non-optimistic) before updating `feedsByKey`; `createPostThunk.fulfilled` prepends/refreshes relevant feeds and increments `postsCount` on `'me'` and `profilesByKey[author.id]`; `deletePostThunk.fulfilled` removes the post from all feeds and decrements `postsCount` on `'me'` (if `isAuthor`) and `profilesByKey[author.id]` — keeping `postsCount` synchronized even when deleted from another route while profile state remains cached.
4. **Logout / Blocked Session / User Switch (`resetSocialData`):** `StudentApp.jsx` dispatches `resetSocialData()` whenever `!user || user.role !== 'STUDENT'` or on sign-out, ensuring viewer-specific `postsCount` and feed caches never carry over across authenticated sessions.

---

## 4. Loading, Error & Empty States

- **Loading:** Shared `Skeleton.jsx` on initial loads; inline button busy state for `Load more` cursor fetches.
- **Error:** `ApiErrorState.jsx` on network/`5xx`; `403` on `/student/subjects/:subjectId/discussions` renders `EmptyState` (`"Enrollment required"` + browse link); `404` on `/student/posts/:postId` or `/student/profile/:studentId` renders `EmptyState` / `NotFoundPage`; `409` on archived discussion writes displays clear inline read-only notice.
- **Empty:** Following feed with no followed students links to student search; empty subject discussions prompt enrolled students to start the first thread (or note archived empty state).
