# Phase 4 — GraphQL `studentWorkspace` & Historical Review Snapshot Migration

**Backend Schema & Resolvers:** `learnx-api/src/modules/graphql/graphql.schema.js`, `learnx-api/src/modules/graphql/graphql.resolvers.js`  
**Shared Frontend Service:** `learnx-mfe/packages/shared/src/services/graphqlService.js`  
**Frontend Attempt Review Pages:** `learnx-mfe/apps/student/src/pages/QuizAttemptDetailsPage.jsx`, `learnx-mfe/apps/admin/src/pages/StudentAttemptDetailsPage.jsx`

---

## 1. GraphQL Domain Ownership After Phase 4

| `studentWorkspace` Field | Source After Phase 4 | Backing Service / Repository |
|---|---|---|
| `subjects` | PostgreSQL | `listSubjects` -> `subjectRepository` |
| `enrollments` | PostgreSQL | `listStudentEnrollments` -> `enrollmentRepository`, `progressRepository` |
| `topics` | PostgreSQL | `listTopics` -> `topicRepository` |
| `questions` | PostgreSQL | `listQuestions` -> `questionRepository` (answer/explanation stripped) |
| `resources` | PostgreSQL | `listResources` -> `resourceRepository` |
| `progress` | PostgreSQL | `getAllStudentProgress` -> `progressRepository` (batched `lesson_resource_completions`) |
| `attempts` | PostgreSQL | `queryQuizAttempts` -> `quizAttemptRepository` (batched topic scores + question results) |
| `analytics` | PostgreSQL | `computeStudentAnalytics` -> PostgreSQL repositories |

All 8 datasets inside `studentWorkspace` now resolve from PostgreSQL while maintaining strict `STUDENT`-only authorization, enrollment scoping, query depth/complexity limits, and zero `correctAnswer` or `explanation` leakage on live `StudentQuestion` objects.

---

## 2. Historical Snapshot Exposure (`QuizQuestionResult`)

`QuizQuestionResult` in `graphql.schema.js` and `STUDENT_WORKSPACE_QUERY` in `graphqlService.js` now expose additive nullable snapshot fields:

```graphql
type QuizQuestionResult {
  questionId: ID!
  subjectId: ID!
  topicId: ID!
  question: String
  options: [String!]
  selectedAnswer: Int!
  correctAnswer: Int!
  correct: Boolean!
  explanation: String
}
```

- New submissions store the question text and 4-option array inside `quiz_attempt_question_results`.
- Existing REST (`GET /api/quiz-attempts`, `GET /api/quiz-attempts/:attemptId`, admin endpoints) and GraphQL (`studentWorkspace.attempts`) emit `question` and `options` directly via `toQuizAttemptResponse()`.
- Batched child loading in `progressRepository` (`loadResourceCompletions` with `ANY($1::uuid[])`) and `quizAttemptRepository` (`loadAttemptChildren` with `ANY($1::uuid[])`) avoids N+1 database queries.

---

## 3. Frontend Snapshot Priority & Legacy Fallback

Both [`QuizAttemptDetailsPage.jsx`](file:///learnx-mfe/apps/student/src/pages/QuizAttemptDetailsPage.jsx) and [`StudentAttemptDetailsPage.jsx`](file:///learnx-mfe/apps/admin/src/pages/StudentAttemptDetailsPage.jsx) implement identical resolution priority for every review item:

1. **Historical Snapshot First:** If `typeof result.question === 'string'` and `Array.isArray(result.options) && result.options.length > 0`, render the stored snapshot `question` and `options` even if the live question was subsequently edited or deleted.
2. **Live Question Secondary Fallback:** Otherwise (legacy pre-migration attempts lacking stored snapshots where the live question still exists), fall back to matching the live question by `result.questionId`.
3. **Explicit Unavailable Legacy Fallback:** If neither snapshot nor live question exists, render `Question ${result.questionId} (historical content unavailable)` with `options: []`, never fabricating missing historical text.
