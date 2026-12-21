export const typeDefs = /* GraphQL */ `
  scalar DateTime

  enum EnrollmentStatus {
    ENROLLED
    IN_PROGRESS
    COMPLETED
  }

  enum QuizType {
    SUBJECT
    TOPIC
  }

  enum UserRole {
    STUDENT
    ADMIN
  }

  type Subject {
    id: ID!
    name: String!
    description: String
    image: String
    difficulty: String
    isArchived: Boolean
    archivedAt: DateTime
    createdAt: DateTime
    updatedAt: DateTime
  }

  type Enrollment {
    id: ID!
    studentId: ID!
    subjectId: ID!
    status: EnrollmentStatus!
    enrolledAt: DateTime!
    completedAt: DateTime
    subject: Subject
    totalTopicsCount: Int!
    completedTopicsCount: Int!
    progressPercent: Int!
    createdAt: DateTime
    updatedAt: DateTime
  }

  type Topic {
    id: ID!
    subjectId: ID!
    name: String!
    description: String
    order: Int
    difficulty: String
    estimatedMinutes: Int
    prerequisites: String
    createdAt: DateTime
    updatedAt: DateTime
  }

  # Student-safe projection: correctAnswer and explanation are intentionally omitted
  # from the GraphQL schema so they can never be queried by student clients.
  type StudentQuestion {
    id: ID!
    subjectId: ID!
    topicId: ID!
    question: String!
    options: [String!]!
    difficulty: String
    isArchived: Boolean
    archivedAt: DateTime
    createdAt: DateTime
    updatedAt: DateTime
  }

  type Resource {
    id: ID!
    topicId: ID!
    title: String!
    description: String
    type: String
    url: String!
    estimatedMinutes: Int
    createdAt: DateTime
    updatedAt: DateTime
  }

  type TopicProgress {
    topicId: ID!
    subjectId: ID!
    enrollmentId: ID!
    name: String!
    order: Int
    completed: Boolean!
    completedAt: DateTime
    lastAccessedAt: DateTime
    completedResourceIds: [ID!]!
    completedResourcesCount: Int!
    totalResourcesCount: Int!
    allResourcesCompleted: Boolean!
    questionCount: Int!
    bestQuizScore: Int
    lastQuizScore: Int
    quizPassed: Boolean!
    canComplete: Boolean!
  }

  type QuizTopicScore {
    topicId: ID!
    correct: Int!
    total: Int!
    score: Int!
  }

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

  type QuizAttempt {
    id: ID!
    studentId: ID!
    subjectId: ID!
    topicId: ID
    quizType: QuizType!
    score: Int!
    percentage: Int!
    total: Int!
    correctCount: Int!
    incorrectCount: Int!
    date: DateTime!
    topicScores: [QuizTopicScore!]!
    questionResults: [QuizQuestionResult!]!
    createdAt: DateTime
    updatedAt: DateTime
  }

  type StudentSummary {
    id: ID!
    name: String!
    username: String!
    role: UserRole!
    subjects: [String!]!
    attempts: Int!
    accuracy: Int
    latestScore: Int
    blocked: Boolean!
  }

  type EnrollmentStats {
    totalSubjectsEnrolled: Int!
    completedSubjects: Int!
    inProgressSubjects: Int!
    overallLearningProgress: Int!
    completedTopicsCount: Int!
    totalTopicsCount: Int!
  }

  type QuizStats {
    totalQuizzesAttempted: Int!
    averageQuizScore: Int
    bestQuizPerformance: Int
    latestScore: Int
  }

  type TopicTrend {
    trend: String!
    label: String!
    direction: String!
    symbol: String!
  }

  type TopicHistoryEntry {
    score: Int!
    correct: Int!
    total: Int!
    date: DateTime
    attemptId: ID!
  }

  type PriorityBreakdown {
    masteryGap: Int!
    prerequisiteImpact: Int!
    performanceTrend: Int!
    recency: Int!
    curriculumSequence: Int!
  }

  type PrerequisiteTopicSummary {
    id: ID!
    name: String!
    score: Int
  }

  type TopicAnalytics {
    id: ID!
    subjectId: ID!
    name: String!
    description: String
    order: Int
    difficulty: String
    estimatedMinutes: Int
    prerequisites: String
    score: Int
    correct: Int!
    total: Int!
    level: String!
    trend: TopicTrend!
    history: [TopicHistoryEntry!]!
    lastAssessedDate: DateTime
    isReviewDue: Boolean!
    reviewDueAt: DateTime
    priorityScore: Int!
    priorityBreakdown: PriorityBreakdown!
    prerequisiteGaps: [PrerequisiteTopicSummary!]!
    prerequisitesMastered: [PrerequisiteTopicSummary!]!
    reasons: [String!]!
    recommendedResource: Resource
    createdAt: DateTime
    updatedAt: DateTime
  }

  type TopicRecommendation {
    topicId: ID!
    subjectId: ID!
    name: String!
    level: String!
    priorityScore: Int!
    isReviewDue: Boolean!
    reviewDueAt: DateTime
    reasons: [String!]!
  }

  type StudentMastery {
    strongTopics: [TopicAnalytics!]!
    developingTopics: [TopicAnalytics!]!
    weakTopics: [TopicAnalytics!]!
    notStartedTopics: [TopicAnalytics!]!
    reviewDueTopics: [TopicAnalytics!]!
    topics: [TopicAnalytics!]!
    recommendations: [TopicRecommendation!]!
    recommendedTopic: TopicAnalytics
  }

  type StudentAnalytics {
    studentSummary: StudentSummary!
    enrollmentStats: EnrollmentStats!
    quizStats: QuizStats!
    mastery: StudentMastery!
  }

  type StudentWorkspace {
    subjects: [Subject!]!
    enrollments: [Enrollment!]!
    topics: [Topic!]!
    questions: [StudentQuestion!]!
    resources: [Resource!]!
    progress: [TopicProgress!]!
    attempts: [QuizAttempt!]!
    analytics: StudentAnalytics
  }

  type Query {
    studentWorkspace: StudentWorkspace!
  }
`;
