import { apiClient } from './apiClient.js';

function enrollmentToFrontend(enrollment) {
  if (!enrollment) return enrollment;
  const item = apiClient.toFrontend(enrollment, ['id', 'studentId', 'subjectId']);
  return {
    ...item,
    subject: item.subject ? apiClient.toFrontend(item.subject) : item.subject,
  };
}

export const enrollmentService = {
  async enroll(subjectId) {
    const saved = await apiClient.request('/enrollments', {
      method: 'POST',
      body: JSON.stringify({ subjectId: String(subjectId) }),
    });
    return enrollmentToFrontend(saved);
  },

  async getMyEnrollments() {
    const enrollments = await apiClient.request('/enrollments/me');
    return (enrollments || []).map(enrollmentToFrontend);
  },

  async check(subjectId) {
    const result = await apiClient.request(`/enrollments/check/${encodeURIComponent(subjectId)}`);
    return {
      enrolled: Boolean(result?.enrolled),
      enrollment: enrollmentToFrontend(result?.enrollment || null),
    };
  },

  async getById(id) {
    const enrollment = await apiClient.request(`/enrollments/${encodeURIComponent(id)}`);
    return enrollmentToFrontend(enrollment);
  },
};
