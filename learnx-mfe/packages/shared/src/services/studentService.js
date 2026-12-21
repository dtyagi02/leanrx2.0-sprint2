import { apiClient } from './apiClient.js';

function toFrontendAttempt(attempt) {
  const item = apiClient.toFrontend(attempt, ['id', 'studentId', 'subjectId', 'topicId']);
  return {
    ...item,
    topicScores: item.topicScores?.map((score) => apiClient.toFrontend(score, ['topicId'])) || [],
    questionResults: item.questionResults?.map((answer) => apiClient.toFrontend(answer, ['questionId', 'subjectId', 'topicId'])) || [],
  };
}

function toFrontendEnrollment(enrollment) {
  if (!enrollment) return enrollment;
  const item = apiClient.toFrontend(enrollment, ['id', 'studentId', 'subjectId']);
  return {
    ...item,
    subject: item.subject ? apiClient.toFrontend(item.subject) : item.subject,
  };
}

function toFrontendProgressEntry(entry) {
  return {
    ...apiClient.toFrontend(entry, ['id', 'enrollmentId', 'subjectId', 'topicId']),
    completedResourceIds: (entry?.completedResourceIds || []).map(String),
  };
}

function toFrontendProgressReport(progress) {
  if (!progress) return progress;
  if (Array.isArray(progress)) {
    return progress.map(toFrontendProgressEntry);
  }
  return {
    enrollments: (progress.enrollments || []).map((rep) => ({
      ...apiClient.toFrontend(rep, ['enrollmentId', 'subjectId']),
      subject: rep.subject ? apiClient.toFrontend(rep.subject) : rep.subject,
      completedTopicIds: (rep.completedTopicIds || []).map(String),
      topics: (rep.topics || []).map(toFrontendProgressEntry),
    })),
    completedTopicIds: (progress.completedTopicIds || []).map(String),
    topics: (progress.topics || []).map(toFrontendProgressEntry),
  };
}

export const studentService = {
  async getAll() {
    const students = await apiClient.request('/admin/students');
    return students.map((student) => apiClient.toFrontend(student));
  },

  async getById(studentId) {
    const detail = await apiClient.request(`/admin/students/${encodeURIComponent(studentId)}`);
    const normalized = apiClient.toFrontend(detail);
    return {
      ...normalized,
      enrollments: (normalized.enrollments || []).map(toFrontendEnrollment),
      progress: toFrontendProgressReport(normalized.progress),
    };
  },

  async getMetrics() {
    return apiClient.request('/admin/students/metrics');
  },

  async getEnrollments(studentId) {
    const items = await apiClient.request(`/admin/students/${encodeURIComponent(studentId)}/enrollments`);
    return (items || []).map(toFrontendEnrollment);
  },

  async getProgress(studentId) {
    const report = await apiClient.request(`/admin/students/${encodeURIComponent(studentId)}/progress`);
    return toFrontendProgressReport(report);
  },

  async getAttempts(studentId) {
    const attempts = await apiClient.request(`/admin/students/${encodeURIComponent(studentId)}/quiz-attempts`);
    return (attempts || []).map(toFrontendAttempt);
  },

  async getAttempt(studentId, attemptId) {
    return toFrontendAttempt(
      await apiClient.request(
        `/admin/students/${encodeURIComponent(studentId)}/quiz-attempts/${encodeURIComponent(attemptId)}`,
      ),
    );
  },

  async getAllAttempts({ studentId, subjectId, topicId } = {}) {
    const params = new URLSearchParams();
    if (studentId) params.set('studentId', String(studentId));
    if (subjectId) params.set('subjectId', String(subjectId));
    if (topicId) params.set('topicId', String(topicId));
    const query = params.toString();
    const response = await apiClient.request(`/admin/quiz-attempts${query ? `?${query}` : ''}`);
    const attempts = Array.isArray(response) ? response : response?.items || [];
    return attempts.map(toFrontendAttempt);
  },

  async getAttemptById(attemptId) {
    const attempt = await apiClient.request(`/admin/quiz-attempts/${encodeURIComponent(attemptId)}`);
    return toFrontendAttempt(attempt);
  },

  async getReports() {
    const reports = await apiClient.request('/admin/reports');
    return {
      ...reports,
      subjects: (reports?.subjects || []).map((s) => apiClient.toFrontend(s, ['subjectId'])),
      topics: (reports?.topics || []).map((t) => apiClient.toFrontend(t, ['topicId', 'subjectId'])),
    };
  },

  async setBlocked(studentId, currentlyBlocked) {
    const action = currentlyBlocked ? 'unblock' : 'block';
    return apiClient.toFrontend(
      await apiClient.request(`/admin/students/${encodeURIComponent(studentId)}/${action}`, { method: 'PATCH' }),
    );
  },
};
