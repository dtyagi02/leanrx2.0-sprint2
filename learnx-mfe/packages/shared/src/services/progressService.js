// Records and reads quiz attempts plus lesson/resource/topic completion progress.
// Talks to /api/quiz-attempts and /api/progress on the LearnX backend.

import { apiClient } from './apiClient.js';

function attemptToFrontend(attempt) {
  return {
    ...attempt,
    subjectId: attempt.subjectId == null ? null : String(attempt.subjectId),
    topicId: attempt.topicId == null ? null : String(attempt.topicId),
    studentId: attempt.studentId == null ? undefined : String(attempt.studentId),
    id: String(attempt.id),
    topicScores: (attempt.topicScores || []).map((ts) => ({
      ...ts,
      topicId: ts.topicId == null ? null : String(ts.topicId),
    })),
    questionResults: (attempt.questionResults || []).map((result) => ({
      ...result,
      questionId: String(result.questionId),
      subjectId: result.subjectId == null ? null : String(result.subjectId),
      topicId: result.topicId == null ? null : String(result.topicId),
    })),
  };
}

function attemptToBackend(attempt) {
  return {
    subjectId: attempt.subjectId == null ? null : String(attempt.subjectId),
    topicId: attempt.topicId == null ? null : String(attempt.topicId),
    quizType: attempt.quizType,
    questionResults: (attempt.questionResults || []).map((result) => ({
      questionId: String(result.questionId),
      ...(result.subjectId != null ? { subjectId: String(result.subjectId) } : {}),
      ...(result.topicId != null ? { topicId: String(result.topicId) } : {}),
      selectedAnswer: result.selectedAnswer ?? -1,
    })),
  };
}

function lessonProgressToFrontend(item) {
  if (!item) return item;
  return {
    ...item,
    id: item.id != null ? String(item.id) : item.id,
    enrollmentId: item.enrollmentId != null ? String(item.enrollmentId) : item.enrollmentId,
    subjectId: item.subjectId != null ? String(item.subjectId) : item.subjectId,
    topicId: item.topicId != null ? String(item.topicId) : item.topicId,
    completedResourceIds: (item.completedResourceIds || []).map(String),
  };
}

function subjectProgressToFrontend(progress) {
  if (!progress) return progress;
  return {
    ...progress,
    subjectId: progress.subjectId != null ? String(progress.subjectId) : progress.subjectId,
    enrollmentId: progress.enrollmentId != null ? String(progress.enrollmentId) : progress.enrollmentId,
    topics: (progress.topics || []).map((topic) => ({
      ...topic,
      topicId: String(topic.topicId),
      completedResourceIds: (topic.completedResourceIds || []).map(String),
    })),
  };
}

export const progressService = {
  async getAttempts({ subjectId, topicId } = {}) {
    const params = new URLSearchParams();
    if (subjectId) params.set('subjectId', String(subjectId));
    if (topicId) params.set('topicId', String(topicId));
    const query = params.toString();
    const response = await apiClient.request(`/quiz-attempts${query ? `?${query}` : ''}`);
    const attempts = Array.isArray(response) ? response : response?.items || [];
    return attempts.map(attemptToFrontend);
  },

  async getAttemptById(attemptId) {
    const attempt = await apiClient.request(`/quiz-attempts/${encodeURIComponent(attemptId)}`);
    return attemptToFrontend(attempt);
  },

  async recordAttempt(attempt) {
    const saved = await apiClient.request('/quiz-attempts', {
      method: 'POST',
      body: JSON.stringify(attemptToBackend(attempt)),
    });
    return attemptToFrontend(saved);
  },

  async getAllProgress() {
    const response = await apiClient.request('/progress');
    const topics = Array.isArray(response) ? response : response?.topics || [];
    return topics.map(lessonProgressToFrontend);
  },

  async getSubjectProgress(subjectId) {
    const summary = await apiClient.request(`/progress/subjects/${encodeURIComponent(subjectId)}`);
    return subjectProgressToFrontend(summary);
  },

  async completeResource(resourceId) {
    const result = await apiClient.request(`/progress/resources/${encodeURIComponent(resourceId)}/complete`, {
      method: 'POST',
    });
    return {
      ...result,
      topicProgress: lessonProgressToFrontend(result?.topicProgress),
      subjectProgress: subjectProgressToFrontend(result?.subjectProgress),
      enrollment: result?.enrollment
        ? apiClient.toFrontend(result.enrollment, ['id', 'studentId', 'subjectId'])
        : result?.enrollment,
    };
  },

  async completeTopic(topicId) {
    const result = await apiClient.request(`/progress/topics/${encodeURIComponent(topicId)}/complete`, {
      method: 'POST',
    });
    return {
      ...result,
      topicProgress: lessonProgressToFrontend(result?.topicProgress),
      subjectProgress: subjectProgressToFrontend(result?.subjectProgress),
      enrollment: result?.enrollment
        ? apiClient.toFrontend(result.enrollment, ['id', 'studentId', 'subjectId'])
        : result?.enrollment,
    };
  },
};
