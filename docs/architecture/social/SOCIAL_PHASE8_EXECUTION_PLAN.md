# LearnX — Social Development Phase 8 Formal Execution Plan

**Status:** Execution Plan Ready (Phase 8 Execution Blocked Until Phase 7 Completion & Explicit Authorization)

---

## 1. Entry Prerequisites
1. Complete **Phase 7 implementation and verification** (`0010_social_content_reports_and_moderation.sql`, backend `modules/social-moderation/`, Student `ReportDialog`, Admin `ModerationQueuePage`, `social.phase7-moderation-security.test.js`, RTL tests).
2. Confirm clean Git working tree on `main` and identical migration parity (`0001`–`0010`, Pending `0`) across `learnx` and `learnx_test`.
3. Confirm PostgreSQL `localhost:5432` running and ports `5000` (Host), `5001` (Admin), `5002` (Student), and `8080` (API) available.

---

## 2. Ordered Phase 8 Execution Sequence

1. **Migration & Schema Parity Gate (`learnx` & `learnx_test`):**
   - Run `db:migrate:status`, `db:migrate:down -- --test`, `db:migrate -- --test`, and read-only schema parity checks across all 19+ tables, triggers (including `trg_moderation_audit_logs_immutable` & `prevent_removed_content_reactivation`), constraints (`chk_mod_audit_purge_counts`), and indexes.
2. **Backend Full Suite Verification (`npm --prefix learnx-api test`):**
   - Verify all LMS + GraphQL + Social Phase 2–7 test suites pass cleanly (`0` failures, `0` skipped).
3. **Database Performance Verification (`EXPLAIN (ANALYZE, BUFFERS)`):**
   - Re-verify Phase 6 feed/search/profile plans (`0001`–`0010` refined partial indexes `WHERE moderation_status = 'ACTIVE'`) and Phase 7 moderation queue/audit plans against a populated `learnx_test` dataset.
4. **Frontend Unit & Component Verification (`npm --prefix learnx-mfe run test:run`):**
   - Verify Shared, Host, Admin, and Student test suites pass (`0` failures, `0` skipped).
5. **Production Module Federation Builds (`npm --prefix learnx-mfe run build`):**
   - Build `admin`, `student`, and `host` and inspect generated `dist/` bundles & `remoteEntry.js` manifests.
6. **Complete Playwright E2E Acceptance Suite (`npm --prefix learnx-mfe run test:e2e`):**
   - Implement `learnx-mfe/e2e/social-e2e.spec.js` (or extend `learnx-e2e.spec.js`) to cover every remaining row in `SOCIAL_PHASE8_ACCEPTANCE_MATRIX.md`:
     - LMS Scenarios `A–D` + Error handling.
     - Student `S1–S15` (including Course Discussions, 1-level replies + deleted parent placeholder, mutual follow + Connections lists, archived read-only UI, unenrolled `403` gate, blocked student rejection).
     - Admin `A1–A10` (including Subject archival `409` fallback -> unarchive, Admin social denial `403`, moderation queue filters, hide -> visibility loss -> restore -> permanent remove -> audit history survival).
     - Cross-feature `X1–X8` (including unfollow `Following` refresh, search + multi-page `Load more`, peer `postsCount` isolation, cross-session cache wipe via `resetSocialData`).
   - Run Playwright with runtime pageerror / console-error / `5xx` assertions (`monitor.assertClean()`).
7. **Manual & API Smoke Checklist:**
   - Verify `npm run dev` startup across `/`, `/student`, `/admin` and `/api/health` + `/api/health/ready`.
8. **Documentation Final Sync:**
   - Update `TESTING.md`, `ARCHITECTURE.md` / `API_DOCUMENTATION.md` (if present), and mark `SOCIAL_PHASE_ROADMAP.md` Phase 8 **COMPLETE** with final verified test counts.

---

## 3. Formal Phase 8 Exit Criteria
Phase 8 may be marked **ACCEPTED** iff ALL conditions hold:
- Migrations `0001`–`0010` applied with `0` pending in `learnx` and `learnx_test` and verified schema parity.
- **100% pass rate** (`0` failures, `0` skipped) on backend Vitest, frontend Vitest, all 3 Vite Module Federation production builds, and Playwright E2E (`social` + `LMS`).
- `0` `CRITICAL` or `HIGH` gaps open in `SOCIAL_PHASE8_GAP_REGISTER.md` (`P8-G01` and `P8-G02` resolved).
- All privacy & authorization invariants verified in real PostgreSQL + browser flows (no unenrolled subject leakage, no `correctAnswer`/`explanation` exposure, no Admin leakage into student social APIs, no audit log mutability).
- Clean working tree on `main` and final acceptance commit pushed to `origin/main`.
