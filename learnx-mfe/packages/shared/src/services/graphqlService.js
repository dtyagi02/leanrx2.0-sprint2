import { apiClient } from './apiClient.js';

export const STUDENT_WORKSPACE_QUERY = /* GraphQL */ `
  query StudentWorkspace {
    studentWorkspace {
      subjects {
        id
        name
        description
        image
        difficulty
      }
      enrollments {
        id
        studentId
        subjectId
        status
        enrolledAt
        completedAt
        totalTopicsCount
        completedTopicsCount
        progressPercent
        subject {
          id
          name
          description
          image
          difficulty
        }
      }
      topics {
        id
        subjectId
        name
        description
        order
        difficulty
        estimatedMinutes
        prerequisites
      }
      questions {
        id
        subjectId
        topicId
        question
        options
        difficulty
      }
      resources {
        id
        topicId
        title
        description
        type
        url
        estimatedMinutes
      }
      progress {
        topicId
        subjectId
        enrollmentId
        name
        order
        completed
        completedAt
        lastAccessedAt
        completedResourceIds
        completedResourcesCount
        totalResourcesCount
        allResourcesCompleted
        questionCount
        bestQuizScore
        lastQuizScore
        quizPassed
        canComplete
      }
      attempts {
        id
        studentId
        subjectId
        topicId
        quizType
        score
        percentage
        total
        correctCount
        incorrectCount
        date
        topicScores {
          topicId
          correct
          total
          score
        }
        questionResults {
          questionId
          subjectId
          topicId
          question
          options
          selectedAnswer
          correctAnswer
          correct
          explanation
        }
      }
      analytics {
        studentSummary {
          id
          name
          username
          role
          subjects
          attempts
          accuracy
          latestScore
          blocked
        }
        enrollmentStats {
          totalSubjectsEnrolled
          completedSubjects
          inProgressSubjects
          overallLearningProgress
          completedTopicsCount
          totalTopicsCount
        }
        quizStats {
          totalQuizzesAttempted
          averageQuizScore
          bestQuizPerformance
          latestScore
        }
        mastery {
          strongTopics {
            id
            subjectId
            name
            score
            level
          }
          developingTopics {
            id
            subjectId
            name
            score
            level
          }
          weakTopics {
            id
            subjectId
            name
            score
            level
          }
          notStartedTopics {
            id
            subjectId
            name
            score
            level
          }
          reviewDueTopics {
            id
            subjectId
            name
            score
            level
            isReviewDue
            reviewDueAt
          }
          topics {
            id
            subjectId
            name
            score
            level
          }
          recommendations {
            topicId
            subjectId
            name
            level
            priorityScore
            isReviewDue
            reviewDueAt
            reasons
          }
          recommendedTopic {
            id
            subjectId
            name
            score
            level
            priorityScore
            isReviewDue
            reviewDueAt
            reasons
          }
        }
      }
    }
  }
`;

function statusFromGraphqlError(error) {
  const httpStatus = error?.extensions?.http?.status;
  if (typeof httpStatus === 'number') return httpStatus;
  const code = error?.extensions?.code;
  if (code === 'UNAUTHENTICATED') return 401;
  if (code === 'FORBIDDEN') return 403;
  if (code === 'GRAPHQL_VALIDATION_FAILED' || code === 'GRAPHQL_PARSE_FAILED' || code === 'BAD_USER_INPUT') {
    return 400;
  }
  return 500;
}

function isAnalyticsOnlyError(errors) {
  return (
    Array.isArray(errors) &&
    errors.length > 0 &&
    errors.every(
      (err) =>
        Array.isArray(err?.path) &&
        err.path[0] === 'studentWorkspace' &&
        err.path[1] === 'analytics',
    )
  );
}

function normalizeEnrollment(enrollment) {
  if (!enrollment) return enrollment;
  const normalized = apiClient.toFrontend(enrollment, ['id', 'studentId', 'subjectId']);
  return {
    ...normalized,
    subject: normalized.subject ? apiClient.toFrontend(normalized.subject) : normalized.subject,
  };
}

function normalizeProgressEntry(entry) {
  if (!entry) return entry;
  return {
    ...entry,
    ...(entry.id != null ? { id: String(entry.id) } : {}),
    enrollmentId: entry.enrollmentId != null ? String(entry.enrollmentId) : entry.enrollmentId,
    subjectId: entry.subjectId != null ? String(entry.subjectId) : entry.subjectId,
    topicId: entry.topicId != null ? String(entry.topicId) : entry.topicId,
    completedResourceIds: (entry.completedResourceIds || []).map(String),
  };
}

function normalizeAttempt(attempt) {
  if (!attempt) return attempt;
  return {
    ...attempt,
    id: String(attempt.id),
    studentId: attempt.studentId == null ? undefined : String(attempt.studentId),
    subjectId: attempt.subjectId == null ? null : String(attempt.subjectId),
    topicId: attempt.topicId == null ? null : String(attempt.topicId),
    topicScores: (attempt.topicScores || []).map((ts) => ({
      ...ts,
      topicId: ts.topicId == null ? null : String(ts.topicId),
    })),
    questionResults: (attempt.questionResults || []).map((result) => ({
      ...result,
      questionId: String(result.questionId),
      subjectId: result.subjectId == null ? null : String(result.subjectId),
      topicId: result.topicId == null ? null : String(result.topicId),
      question: result.question ?? null,
      options: Array.isArray(result.options) ? result.options.map(String) : null,
    })),
  };
}

function normalizeAnalyticsTopic(topic) {
  return topic ? apiClient.toFrontend(topic, ['topicId', 'subjectId', 'id']) : topic;
}

function normalizeAnalytics(analytics) {
  if (!analytics) return null;
  const mastery = analytics.mastery || {};
  return {
    ...analytics,
    studentSummary: analytics.studentSummary
      ? apiClient.toFrontend(analytics.studentSummary, ['id'])
      : analytics.studentSummary,
    mastery: {
      ...mastery,
      strongTopics: (mastery.strongTopics || []).map(normalizeAnalyticsTopic),
      developingTopics: (mastery.developingTopics || []).map(normalizeAnalyticsTopic),
      weakTopics: (mastery.weakTopics || []).map(normalizeAnalyticsTopic),
      notStartedTopics: (mastery.notStartedTopics || []).map(normalizeAnalyticsTopic),
      reviewDueTopics: (mastery.reviewDueTopics || []).map(normalizeAnalyticsTopic),
      topics: (mastery.topics || []).map(normalizeAnalyticsTopic),
      recommendations: (mastery.recommendations || []).map(normalizeAnalyticsTopic),
      recommendedTopic: normalizeAnalyticsTopic(mastery.recommendedTopic || null),
    },
  };
}

export function normalizeStudentWorkspace(workspace, { analyticsUnavailable = false } = {}) {
  if (!workspace) return null;
  return {
    subjects: apiClient.toFrontendList(workspace.subjects || []),
    enrollments: (workspace.enrollments || []).map(normalizeEnrollment),
    topics: apiClient.toFrontendList(workspace.topics || [], ['id', 'subjectId']),
    questions: apiClient.toFrontendList(workspace.questions || [], ['id', 'subjectId', 'topicId']),
    resources: apiClient.toFrontendList(workspace.resources || [], ['id', 'topicId']),
    progress: (workspace.progress || []).map(normalizeProgressEntry),
    attempts: (workspace.attempts || []).map(normalizeAttempt),
    analytics: analyticsUnavailable ? undefined : normalizeAnalytics(workspace.analytics),
  };
}

export const graphqlService = {
  async query(query, variables = {}, options = {}) {
    const { suppressUnauthorizedEvent = false, allowPartialErrors = false, headers } = options;
    const payload = await apiClient.request('/graphql', {
      method: 'POST',
      body: JSON.stringify({ query, variables }),
      suppressUnauthorizedEvent,
      headers,
    });

    if (Array.isArray(payload?.errors) && payload.errors.length > 0) {
      const canFallbackPartial = allowPartialErrors && isAnalyticsOnlyError(payload.errors) && payload?.data?.studentWorkspace;
      if (!canFallbackPartial) {
        const firstError = payload.errors[0];
        const status = statusFromGraphqlError(firstError);
        const isBlockedRevocation = status === 403 && firstError?.message === 'access denied from the admin';

        if (!suppressUnauthorizedEvent && (status === 401 || isBlockedRevocation)) {
          window.dispatchEvent(new Event('learnx:unauthorized'));
        }

        const error = new Error(firstError?.message || 'GraphQL request failed');
        error.status = status;
        error.graphqlErrors = payload.errors;
        throw error;
      }
    }

    if (!payload?.data) {
      throw new Error('GraphQL response did not include data');
    }

    return {
      data: payload.data,
      errors: payload.errors || null,
    };
  },

  async getStudentWorkspace(options = {}) {
    const { data, errors } = await graphqlService.query(STUDENT_WORKSPACE_QUERY, {}, {
      ...options,
      allowPartialErrors: true,
    });

    return normalizeStudentWorkspace(data?.studentWorkspace, {
      analyticsUnavailable: isAnalyticsOnlyError(errors),
    });
  },
};

