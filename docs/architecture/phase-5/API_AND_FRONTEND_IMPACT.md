# Phase 5 — API and Frontend Impact Assessment

---

## 1. REST Endpoints Inventory

| Domain / Route Prefix | Methods | Controller / Service / Repository | MongoDB Accessed? | Frontend / External Contract Notes |
|---|---|---|---|---|
| `GET /api/health` | `GET` | `health.routes.js` | **Yes** (`mongoose.connection.readyState === 1`) | Consumed every 15s by `learnx-mfe/packages/shared/src/useApiStatus.js` (`response.ok` only; HTTP 200 regardless, body carries `database: 'connected' \| 'disconnected'`) |
| `GET /api/health/ready` | `GET` | `health.routes.js` | **Yes** (`mongoConnected && pgResult.ready`) | Returns `503 not_ready` if MongoDB disconnects; exposes `databases: { mongodb, postgres }` |
| `/api/auth/*` | `POST`, `GET` | `identity.controller.js` / `identity.service.js` / `identity.repository.js` | **No** (PG only) | Sends/verifies HttpOnly `learnx_token`; uses `allocateTransitionalMongoId()` (`mongoose` import) on register |
| `/api/subjects/*` | `GET`, `POST`, `PUT`, `DELETE` | `subject.*` / `subject.repository.js` | **No** (PG only) | Validates `:id` via `validateObjectIdParam` |
| `/api/topics/*` | `GET`, `POST`, `PUT`, `DELETE` | `topic.*` / `topic.repository.js` | **No** (PG only) | Validates `:id` and `subjectId` as 24-hex ObjectIds |
| `/api/questions/*` | `GET`, `POST`, `PUT`, `DELETE` | `question.*` / `question.repository.js` | **No** (PG only) | Strips `correctAnswer`/`explanation` for `STUDENT`; validates parent ObjectIds |
| `/api/resources/*` | `GET`, `POST`, `PUT`, `DELETE` | `resource.*` / `resource.repository.js` | **No** (PG only) | Imports `RESOURCE_TYPES` constant from `resource.model.js` inside `resource.schema.js` |
| `/api/enrollments/*` | `GET`, `POST` | `enrollment.*` / `enrollment.repository.js` | **No** (PG only) | Imports `ENROLLMENT_STATUSES` from `enrollment.model.js` |
| `/api/progress/*` | `GET`, `POST` | `progress.*` / `progress.repository.js` | **No** (PG only) | Pure PostgreSQL ACID transactions |
| `/api/quiz-attempts/*` | `GET`, `POST` | `quizAttempt.*` / `quizAttempt.repository.js` | **No** (PG only) | Pure PostgreSQL ACID transactions & snapshot persistence |
| `/api/analytics/*` | `GET` | `analytics.*` -> PG repositories | **No** (PG only) | Pure PostgreSQL queries + in-memory mastery metrics |
| `/api/admin/*` | `GET`, `PATCH` | `admin.*` -> PG repositories | **No** (PG only) | Pure PostgreSQL aggregations (`aggregateStudentMetrics`, `aggregateBySubject`, `aggregateByTopic`) |

---

## 2. GraphQL Endpoint (`POST /api/graphql`)

- **Schema & Resolvers:** `graphql.routes.js`, `graphql.schema.js`, `graphql.resolvers.js`.
- **MongoDB Access:** **None.** Every field of `studentWorkspace` (`subjects`, `enrollments`, `topics`, `questions`, `resources`, `progress`, `attempts`, `analytics`) delegates to PostgreSQL-backed services.
- **ID Contract:** Exposed GraphQL `ID!` fields still serialize `legacy_mongo_id || id` (24-hex strings).

---

## 3. Frontend (`learnx-mfe`) Impact Summary

1. **`useApiStatus.js` (`learnx-mfe/packages/shared/src/useApiStatus.js`):**
   - Polls `GET /api/health` (`API_BASE_URL + '/health'`) every 15s and checks `response.ok` (`200`) to display the shell's "Connected / Offline" badge. It does **not** parse `body.database`, though updating `/api/health`'s `database` field to report PostgreSQL health preserves `200` + JSON keys cleanly while removing the stale Mongo probe.
2. **Services (`apiClient.js`, `graphqlService.js`, `subjectService.js`, `topicService.js`, `questionService.js`, `resourceService.js`, `enrollmentService.js`, `progressService.js`, `studentService.js`):**
   - `apiClient.js` normalizes all `id`, `*Id`, and `*Ids` fields as opaque strings without parsing or assuming BSON layout. No frontend component calls MongoDB directly or relies on `_id` (backend mappers already emit `id`).
3. **Contract Compatibility Risk:**
   - **Zero breaking changes** if MongoDB is retired while keeping `legacy_mongo_id` 24-hex external IDs intact (`crypto.randomBytes(12).toString('hex')` / hex regex validation).
   - **Moderate test/URL blast radius** only if external IDs are later changed from 24-hex strings to 36-char UUIDs (outside core MongoDB retirement).
