# LearnX — Social Development Phase 8 Acceptance Matrix

**Last Reconciled:** 2026-12-22 (`Phase 8 Complete — Local Release Acceptance Passed`; Staging/Production Deployment & CI Pending)  
**Coverage Classifications Used Below:**
- **Verified in Playwright** — Exercised end-to-end in `learnx-mfe/e2e/*.spec.js` against live Host/Admin/Student MFEs, Express API, and PostgreSQL `learnx_test`.
- **Verified in backend integration tests only** — Verified against real PostgreSQL `learnx_test` in `learnx-api/tests/`.
- **Verified in frontend unit/component tests only** — Verified in JSDOM Vitest/RTL (`learnx-mfe/**/*.test.{js,jsx}`).
- **Not tested** — No automated test covers this requirement yet.

---

## 1. Phase-by-Phase E2E Coverage Mapping

### Social Phase 2: Profiles & Follows
| Capability | Current Verification Status | Target E2E Stage |
|---|---|---|
| Profile retrieval (`/me`, `/:studentId`) | **Verified in Playwright** (`phase8-2-profiles-follows.spec.js`, `learnx-e2e.spec.js`) | Phase 8.2 (Done) |
| Profile editing (`name`, `bio`, immutable `username`) | **Verified in Playwright** (`phase8-2-profiles-follows.spec.js` — incl. invalid input & reload) | Phase 8.2 (Done) |
| Student discovery (`/search`, blocked-student exclusion) | **Verified in Playwright** (`phase8-2-profiles-follows.spec.js`; multi-page cursor pagination in RTL/API) | Phase 8.2 (Done) |
| Follow & unfollow | **Verified in Playwright** (`phase8-2-profiles-follows.spec.js`, `phase8-2-feeds-sessions-privacy.spec.js`) | Phase 8.2 (Done) |
| Followers & following lists (`/followers`, `/following`) | **Verified in Playwright** (`phase8-2-profiles-follows.spec.js`) | Phase 8.2 (Done) |
| Profile counts (`followersCount`, `followingCount`, `postsCount`) | **Verified in Playwright** (`phase8-2-profiles-follows.spec.js`, `phase8-2-feeds-sessions-privacy.spec.js`) | Phase 8.2 (Done) |

### Social Phase 3: Discussions & Subject Archival
| Capability | Current Verification Status | Target E2E Stage |
|---|---|---|
| General posts (create, edit, soft-delete) | **Verified in Playwright** (`phase8-2-discussions-comments.spec.js`, `learnx-e2e.spec.js`) | Phase 8.2 (Done) |
| Subject discussions (`/subjects/:id/discussions`) | **Verified in Playwright** (`phase8-2-discussions-comments.spec.js` across `ENROLLED`/`IN_PROGRESS`/`COMPLETED`) | Phase 8.2 (Done) |
| Subject archival (`PATCH /admin/subjects/:id/archive` & `409` delete) | **Verified in Playwright** (`phase8-4-archival-and-auth-revocation.spec.js` — delete `409` -> `Archive` -> catalog hide/409 -> `Unarchive`) | Phase 8.4 (Done) |
| Archived discussion read access (`200`) | **Verified in Playwright** (`phase8-2-discussions-comments.spec.js`) | Phase 8.2 (Done) |
| Archived discussion write restrictions (`409`) | **Verified in Playwright** (`phase8-2-discussions-comments.spec.js`) | Phase 8.2 (Done) |
| Enrollment privacy (`403` before `404`/`409`) | **Verified in Playwright** (`phase8-2-discussions-comments.spec.js`, `phase8-2-feeds-sessions-privacy.spec.js`) | Phase 8.2 (Done) |

### Social Phase 4: Comments & 1-Level Replies (Placeholder-Free)
| Capability | Current Verification Status | Target E2E Stage |
|---|---|---|
| Comment creation | **Verified in Playwright** (`phase8-2-discussions-comments.spec.js`) | Phase 8.2 (Done) |
| 1-level reply creation (no reply-to-reply) | **Verified in Playwright** (`phase8-2-discussions-comments.spec.js`) | Phase 8.2 (Done) |
| Comment & reply editing | **Verified in Playwright** (`phase8-2-discussions-comments.spec.js` + `403` cross-user denial) | Phase 8.2 (Done) |
| Comment & reply deletion | **Verified in Playwright** (`phase8-2-discussions-comments.spec.js` — individual reply vs parent thread) | Phase 8.2 (Done) |
| Parent deletion hiding entire reply thread (no placeholders) | **Verified in Playwright** (`phase8-2-discussions-comments.spec.js`) | Phase 8.2 (Done) |
| Comment cursor pagination & ascending order | **Verified in Playwright** (`phase8-4-pagination-search-graphql.spec.js` — 22 top-level + replies + identical timestamps + deleted/hidden/removed excluded) | Phase 8.4 (Done) |

### Social Phase 5: Post Likes
| Capability | Current Verification Status | Target E2E Stage |
|---|---|---|
| Like & unlike on Community & PostDetail | **Verified in Playwright** (`learnx-e2e.spec.js`) | Phase 8.2 (Done) |
| Like persistence across browser reload | **Verified in Playwright** (`learnx-e2e.spec.js`) | Phase 8.2 (Done) |
| Like count consistency & unenrolled/hidden 403/404 | **Verified in Playwright** (`learnx-e2e.spec.js` counts, `phase8-2-feeds-sessions-privacy.spec.js` unenrolled `403`); hidden-post `404` like in API/8.3 | Phase 8.3 / 8.4 |

### Social Phase 6: Feeds, Search & Pagination
| Capability | Current Verification Status | Target E2E Stage |
|---|---|---|
| General feed & Following feed | **Verified in Playwright** (`phase8-2-feeds-sessions-privacy.spec.js`, `learnx-e2e.spec.js`) | Phase 8.2 (Done) |
| Subject feed & Author feed | **Verified in Playwright** (`phase8-2-feeds-sessions-privacy.spec.js`, `phase8-2-discussions-comments.spec.js`) | Phase 8.2 (Done) |
| Submit-only search + Clear | **Verified in Playwright** (`phase8-2-feeds-sessions-privacy.spec.js`, `phase8-4-pagination-search-graphql.spec.js` — literal `%` & `_` escape) | Phase 8.4 (Done) |
| Multi-page cursor pagination (`Load more`) | **Verified in Playwright** (`phase8-2-feeds-sessions-privacy.spec.js` incl. mid-pagination insert) | Phase 8.2 (Done) |
| SQL visibility filtering & viewer-scoped `postsCount` | **Verified in Playwright** (`phase8-2-feeds-sessions-privacy.spec.js` — hidden/removed & unenrolled excluded) | Phase 8.2 (Done) |

### Social Phase 7: Moderation, Authorization & Audit Integrity
| Capability | Current Verification Status | Target E2E Stage |
|---|---|---|
| Student report submission (`POST /api/social/reports`) | **Verified in Playwright** (`phase8-3-reporting.spec.js` — posts, comments, replies, all 7 reasons, archived subject) | Phase 8.3 (Done) |
| Duplicate open report blocking (`409`) | **Verified in Playwright** (`phase8-3-reporting.spec.js` — duplicate UI alert + multi-reporter `201`) | Phase 8.3 (Done) |
| Designated moderator authorization (`can_moderate_social = TRUE`) | **Verified in Playwright** (`phase8-3-moderator-authorization.spec.js`, `phase8-4-archival-and-auth-revocation.spec.js` — live revocation) | Phase 8.4 (Done) |
| Ordinary `ADMIN` moderation denial (`403` + hidden nav/route denial) | **Verified in Playwright** (`phase8-3-moderator-authorization.spec.js`) | Phase 8.3 (Done) |
| Moderator report queue & filters/pagination | **Verified in Playwright** (`phase8-3-content-moderation.spec.js`, `openReportDetailInQueue`) | Phase 8.3 (Done) |
| Report transitions (`PENDING -> UNDER_REVIEW -> DISMISSED / RESOLVED_ACTION_TAKEN`) | **Verified in Playwright** (`phase8-3-content-moderation.spec.js` + stale `409` & report independence) | Phase 8.3 (Done) |
| Hide content & Restore content | **Verified in Playwright** (`phase8-3-content-moderation.spec.js` — feeds/search/profile/detail propagation) | Phase 8.3 (Done) |
| Permanent removal (`REMOVED`) & comment thread cascade | **Verified in Playwright** (`phase8-3-content-moderation.spec.js` — placeholder-free parent/reply removal) | Phase 8.3 (Done) |
| Terminal `REMOVED` state (no restore control, `409` API/DB) | **Verified in Playwright** (`phase8-3-content-moderation.spec.js`) | Phase 8.3 (Done) |
| Audit-log read-only persistence & DB immutability | **Verified in Playwright** (`phase8-3-audit-logs.spec.js` — UI filters, pagination, read-only, token correlation, cleanup survival) | Phase 8.3 (Done) |

---

## 2. Formal Phase 8 Acceptance Scenarios

Every scenario below defines the authoritative browser E2E acceptance criteria for Phases `8.1`–`8.4`.

### A. Student & Social Workflows (`S1`–`S14`)

| ID | Priority | Scenario | Preconditions | User Actions | Expected API Behavior | Expected DB State | Expected Browser Behavior | Current Verification Status |
|---|---|---|---|---|---|---|---|---|
| **S1** | P0 | Profile view, edit, student search & connections | `Alice`, `Bob` registered `STUDENT`s | `Alice` edits `name`/`bio` on `/student/profile`, searches `Bob`, opens `Bob`, follows, visits `/followers` & `/following`, unfollows | `PATCH /profiles/me` `200`; `GET /profiles/search` `200`; `POST/DELETE /follows/:id` `200`; `GET /followers`, `/following` `200` | `users.name`/`bio` updated (`username` unchanged); `student_follows` row inserted then removed | Bio & name persist across reload; Follow toggles cleanly; viewer `followingCount` stays independent of target's count | **Verified in Playwright** (`phase8-2-profiles-follows.spec.js`) |
| **S2** | P0 | General post create, edit & delete | `Alice` authenticated | Create post on `/student/community`, edit title/body, verify card, delete via inline confirm | `POST /posts` `201`; `PATCH /posts/:id` `200`; `DELETE /posts/:id` `200` | `discussion_posts` updated, then `deleted_at`/`deleted_by` set | Card renders edits with `Edited` label, disappears on delete, `Your Posts` count decrements | **Verified in Playwright** (`phase8-2-discussions-comments.spec.js`, `learnx-e2e.spec.js`) |
| **S3** | P0 | Subject discussions (enroll -> post -> read) | `Alice` enrolled in Subject X; `Bob` NOT enrolled | `Alice` opens Subject X -> `Course Discussions` -> creates `SUBJECT` post | `GET /posts?feed=subject` `200`; `POST /posts` `201` (`scope: 'SUBJECT'`) | `discussion_posts` row with `scope='SUBJECT'`, `subject_id` set | Subject card & badge render under `/student/subjects/:id/discussions` | **Verified in Playwright** (`phase8-2-discussions-comments.spec.js`) |
| **S4** | P0 | Comments & 1-level replies lifecycle | Active post exists | `Alice` posts comment `C1`; `Bob` replies `R1` under `C1`; `Bob` edits `R1`; `Alice` creates & deletes `C2` | `POST .../comments` `201`; `POST .../replies` `201`; `PATCH .../comments/:id` `200`; `DELETE .../comments/:id` `200` | `discussion_comments` rows created with `parent_comment_id` depth `<= 1`; `C2` soft-deleted | `R1` indented under `C1` with no `Reply` button on `R1`; edit persists on reload | **Verified in Playwright** (`phase8-2-discussions-comments.spec.js`) |
| **S5** | P0 | Parent comment deletion hides entire thread | Parent `C1` has active reply `R1` | `Alice` deletes parent comment `C1` -> reloads `/student/posts/:id` | `DELETE /comments/:c1` `200`; subsequent `GET .../comments` `200` (`items: []`); `GET /posts/:id` shows decremented `commentsCount` | `soft_delete_discussion_comment_thread` sets `deleted_at`/`deleted_by` on `C1` AND `R1`; original `body` preserved | Both `C1` and `R1` disappear cleanly; zero placeholder text rendered | **Verified in Playwright** (`phase8-2-discussions-comments.spec.js`) |
| **S6** | P0 | Post like persistence across routes & reload | Active post exists | Like on Community -> open PostDetail -> reload -> unlike -> back to Community | `PUT/DELETE /posts/:id/like` `200` | `discussion_post_likes` row created then deleted | `Liked 1` (`aria-pressed="true"`) persists across reload; `Like 0` synced back on feed | **Verified in Playwright** (`learnx-e2e.spec.js`) |
| **S7** | P0 | Following feed isolation & unfollow invalidation | `Alice` follows `Bob`, not `Carol`; `Bob` posts | Open Following tab -> confirm `Bob` visible -> unfollow `Bob` -> return to Following tab | `GET ?feed=following` `200`; `DELETE /follows/:bob` `200`; refreshed `GET ?feed=following` omits `Bob` | `student_follows` edge deleted | `Bob`'s posts appear while followed, then disappear cleanly after unfollow cache invalidation | **Verified in Playwright** (`phase8-2-feeds-sessions-privacy.spec.js`, `phase8-2-profiles-follows.spec.js`) |
| **S8** | P0 | Submit-only search & multi-page keyset pagination | 22+ seeded posts with distinct keyword subset | Type search (zero network call), submit via button/Enter, load page 2 (`Load more`), click `Clear` | Zero fetches on input change; `GET ?q=...` & `?cursor=...` return `200` with unique items | Keyset index scan on `discussion_posts` | Second page appends without duplicates; `Clear` restores unfiltered feed | **Verified in Playwright** (`phase8-2-feeds-sessions-privacy.spec.js`) |
| **S9** | P1 | Own vs peer profile posts & hidden subject isolation | `Bob` has 1 `GENERAL` + 1 `SUBJECT X` post; `Alice` unenrolled in X | `Alice` visits `Bob`'s profile (`/student/profile/:bobId`) | `GET /profiles/:bobId` (`postsCount: 1`); `GET ?feed=author` returns general post only | SQL `viewer_enrollments` CTE excludes `SUBJECT X` | `Bob`'s profile shows `1 Post` and hides `Find Students`; zero hint of Subject X post | **Verified in Playwright** (`phase8-2-feeds-sessions-privacy.spec.js`) |
| **S10** | P0 | Unenrolled access denial (`403`) on discussions & reports | `Bob` NOT enrolled in Subject X | Direct navigate `/student/subjects/:xId/discussions`, direct post URL, & `POST /api/social/reports` for hidden/active subject post ID | `GET /posts?feed=subject`, `GET /posts/:id`, `PUT .../like`, `POST /reports` all return `403` before `404` | Zero unauthorized reads or report rows created | Renders `Enrollment required` CTA; never discloses post existence or deletion state | **Verified in Playwright** (`phase8-2-discussions-comments.spec.js`, `phase8-3-reporting.spec.js`) |
| **S11** | P0 | Archived subject discussions read-only & reportable | Subject X has `P1`/`C1`, then Admin archives Subject X | Enrolled `Alice` opens `/subjects/:id/discussions` and `/posts/:p1`, attempts write vs submits report | `GET` `200` (`isArchived: true`); post/comment/like `409` or controls disabled; `POST /api/social/reports` `201` | Historical posts/comments preserved intact; `content_reports` row created | `"Archived Subject (Read-only)"` banner shown; composer, edit, delete, reply, like disabled; `Report` action still enabled | **Verified in Playwright** (`phase8-2-discussions-comments.spec.js`, `phase8-3-reporting.spec.js`) |
| **S12** | P0 | Student content reporting (`POST` & `COMMENT`) & self-report exclusion | `Alice` & `Bob` enrolled/active; `Alice` authored `P1`, `Bob` authored `C1` | `Bob` opens `ReportDialog` on `P1` (`HARASSMENT` + details), cancels once, submits once, retries duplicate; `Alice` checks `P1` buttons | `POST /api/social/reports` `201` (`PENDING`), duplicate `409`; `POST /api/social/reports` self-report `400` | 1 `content_reports` row (`PENDING`); target stays `moderation_status='ACTIVE'` | `Report` button absent on own content; dialog shows confirmation; `P1` stays visible in feed; duplicate returns clean `409` message | **Verified in Playwright** (`phase8-3-reporting.spec.js`) |
| **S13** | P0 | Session switch & logout cache isolation | `Alice` caches feeds & `me` profile, signs out, `Bob` signs in | `Alice` logs out -> `Bob` logs in in same browser context | `POST /logout` `204`; `Bob` `/api/auth/me` `200` | `Alice` `token_version` bumped | `resetSocialData()` clears `Alice`'s cached feeds, profile counts, and active post | **Verified in Playwright** (`phase8-2-feeds-sessions-privacy.spec.js`) |
| **S14** | P0 | Blocked student denied LMS, social & reporting | Active `Bob` blocked by Admin | `Bob` refreshes `/student/community` or attempts `/api/social/reports` | `requireAuth` returns `401` (`tokenVersion` bumped) / `403`, clears cookie | `users.blocked = TRUE`, `token_version` bumped | Redirected cleanly to Login screen; zero social/report access | **Verified in Playwright** (`phase8-4-archival-and-auth-revocation.spec.js`, `learnx-e2e.spec.js`, `phase8-2-profiles-follows.spec.js`) |

---

### B. Admin, Moderation, Authorization & Audit Workflows (`A1`–`A9`)

| ID | Priority | Scenario | Preconditions | User Actions | Expected API Behavior | Expected DB State | Expected Browser Behavior | Current Verification Status |
|---|---|---|---|---|---|---|---|---|
| **A1** | P0 | Admin LMS oversight & curriculum CRUD | Seeded ordinary `admin` (`canModerateSocial: false`) | Admin manages Subject, Topic, Question, Resource, blocks/unblocks Student, checks `/admin/reports` | `/api/subjects`, `/topics`, `/questions`, `/resources`, `/admin/students`, `/admin/reports` `200`/`201` | PostgreSQL curriculum & `blocked` state persisted | Admin workspace renders via `:5001` remote; live student block verified | **Playwright** |
| **A2** | P0 | Subject archival retires subject (`409` delete -> Archive -> Unarchive) | Subject X has discussion history | Admin attempts `Delete` (`409`), clicks `Archive`, verifies Host catalog hides X, clicks `Unarchive` | `DELETE /subjects/:id` `409`; `PATCH /admin/subjects/:id/archive` `200` | `subjects.is_archived` & `archived_at` toggled; `discussion_posts` untouched | Conflict banner & Archive confirmation modal work; archived badge toggles cleanly | **Verified in Playwright** (`phase8-4-archival-and-auth-revocation.spec.js`) |
| **A3** | P0 | Ordinary `ADMIN` denied social moderation UI & APIs | Ordinary `admin` (`canModerateSocial: false`) | `admin` views Admin sidebar, visits `/admin/moderation`, probes `/api/admin/moderation/reports` | `/api/auth/me` `canModerateSocial: false`; `/api/admin/moderation/*` `403` | `users.can_moderate_social = FALSE` | `Moderation` nav link hidden; `/admin/moderation` shows `Designated Social Moderator permissions required`; zero moderation fetches fired | **Verified in Playwright** (`phase8-3-moderator-authorization.spec.js`) |
| **A4** | P0 | Designated moderator denied student social routes (`403`) | Designated moderator `mod_admin` (`canModerateSocial: true`) | `mod_admin` visits `/student/community` or calls `/api/social/*` | `/api/social/*` and `/api/social/reports` all return `403` | Single moderator row (`role='ADMIN'`, `can_moderate_social=TRUE`) | `/student/*` renders `RoleAccessDenied` cleanly | **Verified in Playwright** (`phase8-4-archival-and-auth-revocation.spec.js`, `phase8-3-moderator-authorization.spec.js`) |
| **A5** | P0 | Designated moderator queue filtering & detail inspection | `mod_admin` signed in; open post & comment reports exist | Open `/admin/moderation`, filter by `status`/`targetType`/`reason`/dates, `Load more`, click `Inspect Report` | `GET /admin/moderation/reports` `200` (`countsByStatus`); `GET /reports/:id` `200` | Queries read `content_reports` + `moderation_audit_logs` without mutating state | `Moderation` nav visible; counts accurate; modal renders report, target body/subject/author, and audit history | **Verified in Playwright** (`phase8-3-content-moderation.spec.js`) |
| **A6** | P0 | Report lifecycle transitions (`PENDING -> UNDER_REVIEW -> RESOLVED_ACTION_TAKEN` & `DISMISSED`) + optimistic concurrency | Open reports `R1` (`POST`) & `R2` (`COMMENT`) | `R1`: `Mark Under Review` -> `Resolve with Action` (`HIDE_CONTENT`); `R2`: `Dismiss Report` with note; verify closed state | `PATCH /reports/:id` `200` with `expectedReportStatus`; duplicate stale action `409` | `content_reports.status` updated; 1 audit row per transition in same tx | Queue counts & modal update accurately; closed report removes transition controls | **Verified in Playwright** (`phase8-3-content-moderation.spec.js`) |
| **A7** | P0 | Direct Hide & Restore visibility propagation across MFE | `Bob` follows `Alice`; `P1` active & liked | `mod_admin` runs `HIDE_CONTENT` on `P1` -> `Bob` checks General, Following, Profile (`postsCount`), direct `/posts/:p1` -> `mod_admin` runs `RESTORE_CONTENT` -> `Bob` verifies restored | `PATCH /moderation/posts/:p1` `200`; `GET` feed/profile omits `P1`; `GET/PUT/DELETE .../posts/:p1*` returns `404`; direct moderation leaves open report `R1` unchanged | `moderation_status` `'HIDDEN'` then `'ACTIVE'`; 2 audit rows; open `content_reports` stays open (`PENDING`/`UNDER_REVIEW`) | Notice explicitly states open reports remain open; `P1` vanishes everywhere in Student MFE then reappears after Restore | **Verified in Playwright** (`phase8-3-content-moderation.spec.js`) |
| **A8** | P0 | Permanent comment removal cascades to replies & is terminal | Comment `C1` has active reply `R1` | `mod_admin` runs `REMOVE_CONTENT` on `C1` with confirmation dialog -> Student reloads post -> Moderator re-inspects report | `PATCH /moderation/comments/:c1` `200`; subsequent `RESTORE_CONTENT` `409`; Student `GET .../comments` excludes `C1` & `R1` | `C1` & `R1` both `moderation_status='REMOVED'`; `deleted_at` stays `NULL`; original `body` preserved in DB | Destructive confirmation required; `Restore` & `Hide` buttons absent after `REMOVED`; Student sees neither comment, reply, nor placeholder | **Verified in Playwright** (`phase8-3-content-moderation.spec.js`) |
| **A9** | P0 | Append-only Audit Logs viewer & PostgreSQL immutability | Moderation actions completed during run | Open `Audit Logs` tab, filter by `targetType`/`action`/date, paginate; run DB immutability probe (`UPDATE`/`DELETE`/`TRUNCATE` on `moderation_audit_logs`) | `GET /admin/moderation/audit-logs` `200`; DB direct `UPDATE`/`DELETE`/`TRUNCATE` rejected with `42501` | All new audit entries remain intact without FK loss or tampering | Read-only audit cards display snapshots, reasons, moderator, transitions; zero edit/delete controls exist | **Verified in Playwright** (`phase8-3-audit-logs.spec.js`, `phase8-1-infra.spec.js`) |

---

### C. Privacy & GraphQL Isolation (`G1`)

| ID | Priority | Scenario | Preconditions | Verification | Expected Result | Current Verification Status |
|---|---|---|---|---|---|---|
| **G1** | P0 | GraphQL `studentWorkspace` excludes social & moderation fields and pre-submission quiz answers | Student enrolled in active course with moderated discussions | Intercept `POST /api/graphql` in browser + query prohibited social/moderation fields | `correctAnswer`/`explanation` absent; GraphQL schema rejects moderation/social probes with `GRAPHQL_VALIDATION_FAILED` (`400`) | Pre-submission answer check & GraphQL social/moderation/role/blocked/enrollment isolation: **Verified in Playwright** (`phase8-4-pagination-search-graphql.spec.js`, `learnx-e2e.spec.js`) |
