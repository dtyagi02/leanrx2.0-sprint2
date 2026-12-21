# LearnX — Frontend Audit (`learnx-mfe/`) (Phase 0)

---

## 1. Micro Frontend Topology & Module Federation

`learnx-mfe/` contains three Vite 7 + React 19 applications (`host`, `admin`, `student`) and one shared source package (`packages/shared`), wired via `@originjs/vite-plugin-federation` (`^1.4.1`).

| App | Vite Config | Port (`server`/`preview`) | Entry Point | Exposed / Consumed Federation Modules | Output Dir |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Host** | `vite.host.config.js` | `5000` (`strictPort`) | `apps/host/src/main.jsx` | Consumes `admin/AdminApp` (`:5001/assets/remoteEntry.js`) & `student/StudentApp` (`:5002/assets/remoteEntry.js`) | `dist/host` |
| **Admin** | `vite.admin.config.js` | `5001` (`strictPort`) | `apps/admin/src/standalone.jsx` (standalone) / `AdminApp.jsx` (remote) | Exposes `./AdminApp` (`apps/admin/src/AdminApp.jsx`) | `dist/admin` |
| **Student** | `vite.student.config.js` | `5002` (`strictPort`) | `apps/student/src/standalone.jsx` (standalone) / `StudentApp.jsx` (remote) | Exposes `./StudentApp` (`apps/student/src/StudentApp.jsx`) | `dist/student` |

* **Shared Singletons (`vite.shared-federation.js:8-13`)**: `react`, `react-dom`, `react-router-dom`, and `react-redux` (`singleton: true, requiredVersion: false`).
  * **Important Gap**: `@reduxjs/toolkit`, `framer-motion`, and `lucide-react` are **not** listed in `federatedDependencies`. Because only `StudentApp` uses `@reduxjs/toolkit`, this does not fail today, but sharing state libraries across remotes later requires listing them consistently.
* **Dev vs. Prod Loading (`apps/host/src/remotes.jsx:5-14`)**: When `import.meta.env.DEV` is true, Host bypasses `remoteEntry.js` and lazy-imports `../../admin/src/AdminApp.jsx` and `../../student/src/StudentApp.jsx` directly for HMR; in production builds (`vite build` / `vite preview`), it loads `admin/AdminApp` and `student/StudentApp` over HTTP.
* **Path Alias**: Every Vite config and `vitest.config.js` maps `@shared` -> `packages/shared/src`.

---

## 2. Routing Architecture (`react-router-dom` `^7.13.1`)

### Host Shell (`apps/host/src/main.jsx:15-30`)
Owns the single `<BrowserRouter>` and `<Suspense>`:
* `/` and `/subjects` -> `<Landing />`
* `/subjects/:subjectId` -> `<PublicSubjectPage />`
* `/admin/*` -> `<AdminRemote />`
* `/student/*` -> `<StudentRemote />`
* `*` -> `<NotFoundPage homeTo="/" homeLabel="Return to LearnX Home" />`

### Admin MFE (`apps/admin/src/AdminApp.jsx:38-50`)
Rendered inside `<Shell role="Admin" navItems={adminNavItems}>` when authenticated as `ADMIN`:
* `/` -> `<OverviewPage />`
* `subjects` -> `<SubjectsPage />`
* `subjects/:subjectId` -> `<SubjectDetailPage />`
* `questions` -> `<QuestionsPage />` *(not in `adminNavItems`)*
* `resources` -> `<ResourcesPage />` *(not in `adminNavItems`)*
* `students` -> `<StudentsPage />`
* `students/:studentId` -> `<StudentDetailPage />`
* `students/:studentId/attempts/:attemptId` -> `<StudentAttemptDetailsPage />`
* `reports` -> `<ReportsPage />`
* `settings` -> `<SettingsPage />` *(commented out in `navConfig.js:13`, empty placeholder)*
* `*` -> `<NotFoundPage homeTo="/admin" homeLabel="Back to Admin Overview" />`

### Student MFE (`apps/student/src/StudentApp.jsx:53-66`)
Rendered inside `<Shell role="Student" navItems={studentNavItems}>` when authenticated as `STUDENT`:
* `/` -> `<DashboardPage />`
* `subjects` -> `<SubjectsPage />`
* `subjects/:subjectId` -> `<SubjectTopicsPage />`
* `topics/:topicId` -> `<TopicPage />`
* `quiz/:topicId` -> `<QuizPage />` (Topic Quiz)
* `quiz/subject/:subjectId` -> `<QuizPage />` (Subject Quiz)
* `progress` and `reports` -> `<ProgressPage />`
* `learning-path` -> `<LearningPathPage />` (re-export of `SimpleLearningPathPage`)
* `quiz-history` -> `<QuizHistoryPage />`
* `quiz-history/:attemptId` -> `<QuizAttemptDetailsPage />`
* `*` -> `<NotFoundPage homeTo="/student" homeLabel="Back to Student Dashboard" />`

---

## 3. Authentication State & Route Protection

1. **`useAuth()` (`packages/shared/src/useAuth.js:4-27`)**:
   * Calls `authService.currentUser()` (`GET /api/auth/me` with `suppressUnauthorizedEvent: true`) on mount to hydrate `{ user, loading }`.
   * Listens to `window` `'learnx:unauthorized'` events (dispatched by `apiClient.js` on `401` or `403 "access denied from the admin"`, and by `graphqlService.js` on GraphQL `UNAUTHENTICATED` / blocked `403`) to immediately clear `user` to `null`.
   * Exposes `signIn(username, password)` and `signOut()`.
2. **Admin Guard (`apps/admin/src/useAdminAuth.js`, `AdminApp.jsx:20-34`)**:
   * `loading` -> `"Checking your session..."` screen.
   * `!user` -> `<LoginPage onSuccess={signIn} />` (login only, no self-registration).
   * `user.role !== 'ADMIN'` -> `<RoleAccessDenied requiredRole="Admin" alternateTo="/student" />`.
3. **Student Guard (`apps/student/src/StudentApp.jsx:22-49`)**:
   * `useEffect` dispatches `resetStudentData()` whenever `!user || user.role !== 'STUDENT'`, and `handleSignOut()` clears Redux store before `signOut()`.
   * `loading` -> `"Checking your session..."` screen.
   * `!user` -> `<AuthPage onSuccess={signIn} />` (supports Sign in and Create account).
   * `user.role !== 'STUDENT'` -> `<RoleAccessDenied requiredRole="Student" alternateTo="/admin" />`.

---

## 4. API Service Layer & GraphQL Integration

### HTTP Client (`packages/shared/src/services/apiClient.js`)
* Base URL: `VITE_API_BASE_URL || 'http://localhost:8080/api'`.
* All calls set `credentials: 'include'` and `Content-Type: application/json`.
* Parses `{ message, fieldErrors }` errors, handles `204 No Content`, dispatches `learnx:unauthorized` unless `suppressUnauthorizedEvent: true`, and preserves 24-character MongoDB ObjectId strings via `toFrontend` / `toBackend`.
* **No Apollo Client is installed** in `learnx-mfe/package.json`. GraphQL requests are sent through a lightweight `fetch`-based wrapper (`graphqlService.js`).

### Complete Frontend API Interaction Inventory

| Consumer / Trigger | Service & Method | Protocol | Backend Target |
| :--- | :--- | :--- | :--- |
| `useAuth` mount | `authService.currentUser()` | REST | `GET /api/auth/me` |
| `LoginPage` / `AuthPage` sign in | `authService.login(u, p)` | REST | `POST /api/auth/login` |
| `AuthPage` register | `authService.register(n, u, p)` | REST | `POST /api/auth/register` |
| `Shell` sign out | `authService.logout()` | REST | `POST /api/auth/logout` |
| `Shell` sidebar probe (15s interval) | `useApiStatus()` (`fetch`) | REST | `GET /api/health` |
| Host `StatsSection` / `SubjectExplorerSection` | `subjectService.getAll()`, `subjectService.search()` | REST | `GET /api/subjects` |
| Host `PublicSubjectPage` | `subjectService.getById(id)` | REST | `GET /api/subjects/:id` |
| Student `fetchStudentWorkspace` (Redux) | `graphqlService.getStudentWorkspace()` | **GraphQL** | `POST /api/graphql` (`studentWorkspace`) |
| Student `fetchStudentWorkspace` analytics fallback / `refreshStudentAnalytics` / `syncProgressAfterQuiz` | `analyticsService.getMyAnalytics()` | REST | `GET /api/analytics/me` |
| Student `SubjectsPage` debounced search | `subjectService.search({ q, difficulty })` | REST | `GET /api/subjects?...` |
| Student `SubjectsPage` / `SubjectTopicsPage` enroll | `enrollmentService.enroll(subjectId)` | REST | `POST /api/enrollments` |
| Student `TopicPage` access probe (when topic missing from Redux) | `topicService.getById(topicId)` | REST | `GET /api/topics/:id` |
| Student `TopicPage` complete resource | `progressService.completeResource(id)` | REST | `POST /api/progress/resources/:id/complete` |
| Student `TopicPage` complete topic | `progressService.completeTopic(id)` | REST | `POST /api/progress/topics/:id/complete` |
| Student `QuizPage` submit attempt | `progressService.recordAttempt(payload)` | REST | `POST /api/quiz-attempts` |
| Student `syncProgressAfterQuiz` | `enrollmentService.getMyEnrollments()`, `progressService.getAllProgress()` | REST | `GET /api/enrollments/me`, `GET /api/progress` |
| Admin `OverviewPage`, `SubjectsPage`, `SubjectDetailPage`, `QuestionsPage`, `ResourcesPage` | `subjectService`, `topicService`, `questionService`, `resourceService` (`getAll`, `getById`, `getBySubject`, `save`, `remove`) | REST | `/api/subjects*`, `/api/topics*`, `/api/questions*`, `/api/resources*` |
| Admin `OverviewPage`, `StudentsPage`, `StudentDetailPage`, `StudentAttemptDetailsPage`, `ReportsPage` | `studentService` (`getAll`, `getById`, `getMetrics`, `getAttempts`, `getAttempt`, `getReports`, `setBlocked`) | REST | `/api/admin/*` |

---

## 5. Redux Store & Server vs. Client State Classification

### Redux Store (`apps/student/src/store/studentDataSlice.js`)
State shape: `{ data, status: 'idle' | 'loading' | 'succeeded' | 'failed', error: { message, status } | null }`.
When `status === 'succeeded'`, `data` holds:
* **Server-sourced (fetched via GraphQL `studentWorkspace`)**: `subjects`, `enrollments`, `topics`, `questions` (without `correctAnswer`/`explanation`), `resources`, `progress`, `attempts`, `analytics`.
* **Client-computed (derived on load & after quiz submit)**: `report = analyseProgress(topics, attempts, subjects, { resources })`.

### Server-Owned vs. Client-Owned State (Guidance for Apollo Client Migration)
* **Server-Owned State (candidates for Apollo Client normalized cache + backend mutations/queries)**:
  * Student workspace entities (`subjects`, `enrollments`, `topics`, `questions`, `resources`, `progress`, `attempts`, `analytics`).
  * Auth session (`user`), Admin dashboard/CRUD/oversight collections, and Host public catalog search results.
* **Client-Owned State (should remain in local React state or Redux UI state — do NOT replace wholesale with Apollo)**:
  * Auth form inputs, toggling Login/Register, and validation banners (`AuthPage`, `LoginPage`).
  * In-progress quiz state (`QuizPage`: `index`, `answers[]`, `confirmOpen`, `remainingTime` countdown timer, `submissionStartedRef` lock).
  * `SimpleLearningPathPage` `selectedSubjectId` and derived UI `report` / `focusTopic` calculations (unless fully unified onto backend `analytics`).
  * Layout/navigation UI state: `Shell` `sidebarOpen` & `apiOnline` probe, `AnnouncementBanner` `visible`, `Navbar` scroll/mobile drawer, `SubjectDetailPage` active tab & modal `editing` drafts, `QuizHistoryPage` carousel `offset`/`visibleCount`.

---

## 6. Loading, Error, Empty States & Code Duplication Findings

* **Consistent Patterns**: Almost all Student and Admin pages render `<Skeleton />` on loading, `<ApiErrorState onRetry={...} />` on fetch failure, and `<EmptyState />` on empty/missing data.
* **UI Bugs / Gaps Observed**:
  * `Admin` `SubjectDetailPage.jsx`, `QuestionsPage.jsx`, and `ResourcesPage.jsx` delete items immediately without confirmation or error UI (`QuestionsPage.handleDelete` and `ResourcesPage.handleDelete` have no `try/catch`).
  * `Admin` `StudentAttemptDetailsPage.jsx:12` imports `QuizAnswerReview.jsx` across MFE boundaries (`../../../student/src/components/QuizAnswerReview.jsx`) instead of `@shared`.
  * `Host` `SubjectExplorerSection.jsx:167-172` silently swallows API errors and displays hardcoded `FALLBACK_SUBJECTS` (`topicsCount || 6`), and `StatsSection.jsx` keeps hardcoded `topics: 48, resources: 144, questions: 240`.
* **Duplicated Logic**:
  * Entity ID normalizers are duplicated across `enrollmentService.js`, `progressService.js`, `analyticsService.js`, `studentService.js`, and `graphqlService.js`.
  * Subject mastery/recommendation math runs both server-side (`analytics.service.js` -> `analytics`) and client-side (`learningPathService.analyseProgress()` -> `report`).
  * `formatDate` helper is duplicated in 4 page files (`StudentDetailPage`, `DashboardPage`, `QuizHistoryPage`, `QuizAttemptDetailsPage`).
  * `SubjectsPage`, `SubjectTopicsPage`, `TopicPage`, and `QuizPage` duplicate `if (reduxThunk) ... else directRestService + refresh()` branches.
* **Dead / Unused Frontend Artifacts**:
  * `packages/shared/src/mock/students.js` (0 imports).
  * `packages/shared/src/data/models.js` (0 imports; doc-only `export {}`).
  * `apps/admin/src/pages/SettingsPage.jsx` (empty placeholder; commented out in `navConfig.js`).
  * Dead CSS rules in `packages/shared/src/styles.css` (`.path-step` and the `/* Adaptive Learning Path */` block at line 862+; superseded by `apps/student/src/pages/learningPath.css`).
  * Unused service exports: `progressService.getAttempts/getAttemptById/getSubjectProgress`, `enrollmentService.check/getById`, `studentService.getEnrollments/getProgress/getAllAttempts/getAttemptById`, `questionService.getByTopic`, `resourceService.getByTopic`.
