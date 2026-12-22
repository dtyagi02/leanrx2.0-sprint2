# LearnX — Social Development Phase 8 Gap Register

**Reconciliation Date:** 2026-12-22 (`Phase 8.4 Complete` — Local Release Acceptance Passed)

---

## 1. Critical Security Gaps
*None identified in current backend or frontend code.* (`0` critical gaps: SQL visibility filtering executes before `LIMIT + 1`, enrollment `403` runs before visibility/deleted `404`, `requireModerationCapability()` reads live PostgreSQL state on every request, zero GraphQL social/moderation exposure, and `0010` enforces single moderator + terminal removal + audit triggers.)

---

## 2. High-Priority Functional Gaps
*None open — all Phase 7.1–7.3 features are implemented and unit/integration tested.* (Former `P8-G01` moderation implementation and `P8-G05` single-moderator schema constraint are **Resolved & Verified at API/RTL/DB level**, pending E2E execution below.)

---

## 3. Real-Browser E2E Coverage Gaps (Blocking Phase 8 Completion)

| Gap ID | Severity | Area | Current Evidence | Missing E2E Proof | Target Stage |
|---|---|---|---|---|---|
| **E2E-COV-01** | **RESOLVED** | Phase 7 Student Reporting & Admin Moderation E2E (`S12`, `A3`, `A5`–`A9`) | Verified in Playwright (`phase8-3-reporting.spec.js`, `phase8-3-moderator-authorization.spec.js`, `phase8-3-content-moderation.spec.js`, `phase8-3-audit-logs.spec.js`) | **Closed in Phase 8.3 (`5/5` focused, `18/18` consecutive full E2E runs)**: Student reporting (`POST`, `COMMENT`, replies, 7 reasons, duplicate `409`, multi-reporter, archived subject), ordinary `ADMIN` vs moderator `403`/UI checks, queue filters, explicit report lifecycle & stale `409`, direct hide independence, `HIDE`/`RESTORE`/`REMOVE`, placeholder-free thread removal, and read-only paginated Audit Logs verified | Phase 8.3 (Done) |
| **E2E-COV-02** | **RESOLVED** | Phase 2–4 & 6 Student Browser Journeys (`S1`–`S11`, `S13`) | Verified in Playwright (`phase8-2-profiles-follows.spec.js`, `phase8-2-discussions-comments.spec.js`, `phase8-2-feeds-sessions-privacy.spec.js`) | **Closed in Phase 8.2 (`5/5` focused, `13/13` consecutive full E2E runs)**: profile edit/validation/reload, peer privacy, blocked exclusion, follow/unfollow & lists, General/Subject CRUD & enrollment `403`/archived `409`, 1-level comments/replies & placeholder-free parent delete, submit-only search, `Load more` cursor pagination, unfollow invalidation, and Redux `resetSocialData` switch isolation verified | Phase 8.2 (Done) |
| **E2E-COV-03** | **RESOLVED** | Admin Archival UI, Live Moderator Revocation, Blocked Session, Comment Pagination, Wildcard Search & GraphQL Isolation (`A2`, `A4`, `S14`, `G1`) | Verified in Playwright (`phase8-4-archival-and-auth-revocation.spec.js`, `phase8-4-pagination-search-graphql.spec.js`) | **Closed in Phase 8.4 (`5/5` focused, `23/23` consecutive full E2E runs)**: Admin delete `409` -> `Archive`/`Unarchive` UI, designated moderator `/student/*` `RoleAccessDenied` & `/api/social/*` `403`, live moderator/blocked-student session revocation, comment `Load more` pagination, literal `%`/`_` wildcard search escaping, and GraphQL `studentWorkspace` isolation verified | Phase 8.4 (Done) |

---

## 4. E2E Infrastructure Gaps (**Resolved in Phase 8.1**)

| Gap ID | Severity | Component | Evidence | Status / Remediation Verified | Target Stage |
|---|---|---|---|---|---|
| **E2E-INF-01** | **RESOLVED** | `learnx-mfe/e2e/global-setup.mjs` + `e2eInfra.mjs` | Seeded `admin` stays non-moderator; isolated `e2e_moderator` created & designated via `configureSocialModerator({ transfer: true, useTestDatabase: true })` in `learnx_test` | **Closed & Verified in Playwright (`phase8-1-infra.spec.js`)**: DB invariant (`COUNT(*) WHERE can_moderate_social = TRUE` === `1`) + ordinary `admin` `403`/hidden nav + moderator `200`/`Moderation` nav proven | Phase 8.1 |
| **E2E-INF-02** | **RESOLVED** | Immutable Audit Isolation (`moderation_audit_logs` + `e2eInfra.mjs`) | `capturePgAuditBaseline()`, `createRunToken()`, `filterRunAuditLogs()`, and `fetchRunAuditLogsViaApi()` correlate exact run-token audit records across cursor pages without disabling triggers or using global counts | **Closed & Verified in Playwright (`phase8-1-infra.spec.js`)**: missing/empty/whitespace/similar tokens rejected cleanly, cursor pagination verified, audit rows survive mutable cleanup, and `42501` immutability triggers remain active | Phase 8.1 |
| **E2E-INF-03** | **RESOLVED** | Existing Phase 6 E2E Currency (`learnx-mfe/e2e/learnx-e2e.spec.js`) | Existing `6` LMS + Social Phase 5–6 Playwright scenarios re-run on current `0010` + Phase 7.1–7.4.1 codebase | **Closed & Verified in Playwright**: `8/8` passed cleanly across two consecutive full `test:e2e` runs (`49.9s`, `51.9s`); full Phases 8.2–8.4 workflows remain open above (`E2E-COV-01`..`03`) | Phase 8.1 |

---

## 5. Documentation Gaps & Resolved Findings
- **Resolved in Phase 8.0:** Removed obsolete `Blocked on Phase 7`, comment placeholder criteria, subject purge criteria, and stale test counts (`23/129`, `24/138`) across all 5 Phase 8 & Roadmap documents.
- **Note on Older Phase 7.0 Design Docs:** `SOCIAL_MODERATION_DATABASE_DESIGN.md` and `SOCIAL_MODERATION_TEST_STRATEGY.md` retain original Phase 7.0 design proposals; Phase 8 acceptance criteria strictly follow the reconciled decisions documented in `SOCIAL_PHASE8_PREFLIGHT_REPORT.md` §2 and the updated `SOCIAL_MODERATION_API_CONTRACTS.md` / `SOCIAL_MODERATION_AUTHORIZATION_MATRIX.md` / `SOCIAL_MODERATION_DESIGN.md`.

---

## 6. Non-Blocking Operational Notes (Informational)
- **OBS-01 (Production DB Privilege Boundary):** Local dev/test connects as PostgreSQL superuser `postgres`. Production deployment requires a dedicated non-superuser DB role granted strictly `SELECT, INSERT` on `moderation_audit_logs` (verified at least-privilege role level inside `social.phase7-1-moderation-db.test.js`).
- **OBS-02 (`subject.repository.js:146`):** Uses `ESCAPE '\\'` rather than `ESCAPE E'\\'` (functions identically under `standard_conforming_strings = on`; cosmetic consistency only).
