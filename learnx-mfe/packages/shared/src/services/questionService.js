// Everything about reading and writing Questions.
// Talks to GET/POST/PUT/DELETE /api/questions on the LearnX backend.

import { apiClient } from './apiClient.js';

const ID_FIELDS = ['id', 'subjectId', 'topicId'];

export const questionService = {
  async getAll(options = {}) {
    const questions = await apiClient.request('/questions', options);
    return apiClient.toFrontendList(questions, ID_FIELDS);
  },

  async getById(id, options = {}) {
    const question = await apiClient.request(`/questions/${encodeURIComponent(id)}`, options);
    return question ? apiClient.toFrontend(question, ID_FIELDS) : null;
  },

  async getByTopic(topicId, options = {}) {
    const questions = await apiClient.request(`/questions?topicId=${encodeURIComponent(topicId)}`, options);
    return apiClient.toFrontendList(questions, ID_FIELDS);
  },

  async save(item) {
    const { id, subjectId, topicId, question, options, correctAnswer, explanation, difficulty } = item;
    const payload = apiClient.toBackend(
      {
        subjectId,
        topicId,
        question,
        options,
        correctAnswer: Number(correctAnswer),
        explanation: explanation ?? '',
        difficulty: difficulty || null,
      },
      ['subjectId', 'topicId'],
    );
    const saved = id
      ? await apiClient.request(`/questions/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(payload) })
      : await apiClient.request('/questions', { method: 'POST', body: JSON.stringify(payload) });
    return apiClient.toFrontend(saved, ID_FIELDS);
  },

  async remove(id) {
    await apiClient.request(`/questions/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
};
