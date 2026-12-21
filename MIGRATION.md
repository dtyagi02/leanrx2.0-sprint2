# LearnX Migration Guide: Spring Boot (`assig2/`) to Node.js (`learnx-api/`)

> **Historical Note:** This document describes the earlier cutover from Spring Boot (`assig2/`) to `learnx-api/` + `learnx-mfe/`. Subsequently, in **Migration Phases 1–5C**, `learnx-api/` completed a full domain-by-domain migration from MongoDB/Mongoose to **PostgreSQL (`pg`) + `node-pg-migrate`**, permanently retiring MongoDB and `mongoose` while preserving the 24-character hex API ID contracts and all REST/GraphQL endpoints.

## 1. Architecture Comparison

| Concern | Legacy (`assig2/`) | Active (`learnx-api/` + `learnx-mfe/`) |
| :--- | :--- | :--- |
| Runtime & Framework | Java 21 + Spring Boot 4.1.1 | Node.js + Express.js modular monolith |
| Database & ODM/ORM | H2 / MySQL + Spring Data JPA | MongoDB + Mongoose 8 |
| Primary Identifiers | Numeric `Long` IDs | 24-character MongoDB ObjectId strings |
| Authentication | Spring Security session / cookie | Signed JWT in `learnx_token` HttpOnly cookie + DB `tokenVersion` revocation |
| Password Reset | `/auth/forgot-password` stub | Removed unused client stub (`authService.requestPasswordReset`) |
| Quiz Grading | Exposed `correctAnswer` to client | Server-authoritative grading (`correctAnswer` & `explanation` stripped before submission) |
| Content Access Control | Open topic/question endpoints | Active `Enrollment` verified by backend middleware (`requireEnrollmentFor`) |
| Progress Tracking | Quiz scores only | Per-resource completion, 60% quiz gate for topic completion, and derived course `%` |
| Multi-Doc Atomicity | SQL transactions | MongoDB replica-set ACID transactions (`withTransaction`) with `503` standalone guard |
| Frontend Architecture | React + Vite Module Federation (`host`, `admin`, `student`) | Preserved intact; API client, services, and UI flows aligned to Express contracts |

---

## 2. Key Migration Changes Applied

1. **String ObjectId Normalization (`apiClient.js`, `progressService.js`, `learningPathService.js`)**:
   - Eliminated `Number()` casts in `toBackend` and `attemptToBackend` plus numeric sort tie-breakers so 24-char ObjectIds remain strings end-to-end.
2. **Server-Graded Quiz Security (`QuizPage.jsx`, `QuizAnswerReview.jsx`)**:
   - Removed client-side answer inspection (`q.correctAnswer`) and client score calculation; submissions send `questionResults` and render server-returned `score`, `correctAnswer`, `correct`, and `explanation`.
3. **Enrollment & Progress UI Integration (`SubjectsPage.jsx`, `SubjectTopicsPage.jsx`, `TopicPage.jsx`)**:
   - Added search/difficulty filtering, enrollment actions (`409` duplicate handling), enrollment gates (`403` handling), resource completion, and topic completion feedback.
4. **Admin Oversight & Live Reporting (`ReportsPage.jsx`, `StudentDetailPage.jsx`, `navConfig.js`)**:
   - Replaced static placeholder reports with live `GET /api/admin/reports` aggregations and added enrollment progress & block/unblock controls on student oversight pages.
5. **Spring Boot Reference Cutover**:
   - Updated `ApiErrorState.jsx` user error text from `assig2` / `./mvnw spring-boot:run` to `learnx-api`.
   - Updated `README.md`, `learnx-mfe/README.md`, `models.js`, and `QuizPage.test.jsx` references.
   - Added `RoleAccessDenied.jsx`, `NotFoundPage.jsx`, public course detail `/subjects/:subjectId`, and Vite `preview` port configs (`5000`/`5001`/`5002`).

---

## 3. Cutover Verification

The complete LMS operates end-to-end with `assig2/` stopped, verified by:
- **Backend Vitest suite** (`61/61` tests passing against Express + MongoDB replica set).
- **Frontend Vitest suite** (`95/95` tests passing cleanly).
- **Production Vite Module Federation builds** (`admin`, `student`, `host` built cleanly).
- **Playwright real-browser E2E suite** (`4/4` suites passing in Chrome against `http://localhost:5000` loading `http://localhost:5001/assets/remoteEntry.js` and `http://localhost:5002/assets/remoteEntry.js` while talking to `http://localhost:8080/api`).

---

## 4. Retained Legacy Components

- `assig2/` remains unmodified on disk solely as a legacy Spring Boot reference implementation. No active frontend code, build config, or runtime startup script depends on `assig2/`.
