# LearnX Frontend (`learnx-mfe`)

Three Vite + React 19 Module Federation applications (`host`, `admin`, `student`) sharing one design system and API service layer, backed by the Node.js/Express API (`learnx-api`).

```
apps/
  host/      shell & public catalog (port 5000) - loads admin/student remotes
  admin/     admin workspace (port 5001) - curriculum CRUD, students, reports
  student/   student workspace (port 5002) - enrollment, progress, quizzes, learning path

packages/
  shared/
    src/
      components/     Shell, Card, Modal, Badge, EmptyState, NotFoundPage, RoleAccessDenied, etc.
      data/           models.js - entity contract reference
      services/       apiClient.js + domain service modules calling learnx-api
      useAuth.js      session resolution and learnx:unauthorized listener
      useApiStatus.js /api/health sidebar status probe
      styles.css      shared stylesheet
```

## Running Locally

Start `learnx-api` on `http://localhost:8080` first (see root `README.md` / `learnx-api/README.md`):

```powershell
cd learnx-api
npm run dev
```

Then run the frontend in either development or production Module Federation mode:

```powershell
cd learnx-mfe
npm install

# Development servers: host (5000), admin (5001), student (5002)
npm run dev

# Production Module Federation preview (loads remoteEntry.js across 5001 & 5002)
npm run build
npm run preview:all
```

Open `http://localhost:5000`. Optionally set `VITE_API_BASE_URL` if the backend runs on a non-default URL.

## Testing

```powershell
# Unit & React Testing Library component tests
npm run test:run

# Production builds
npm run build

# Real-browser Playwright E2E suite (requires Chrome & PostgreSQL test database learnx_test)
npm run test:e2e
```
