// Everything about reading and writing Topics.
// Talks to GET/POST/PUT/DELETE /api/topics on the LearnX backend.

import { apiClient } from './apiClient.js';

const ID_FIELDS = ['id', 'subjectId'];

export const topicService = {
  async getAll(options = {}) {
    const topics = await apiClient.request('/topics', options);
    return apiClient.toFrontendList(topics, ID_FIELDS);
  },

  async getById(id, options = {}) {
    const topic = await apiClient.request(`/topics/${encodeURIComponent(id)}`, options);
    return topic ? apiClient.toFrontend(topic, ID_FIELDS) : null;
  },

  // Topics for one subject, already returned in learning order by the backend.
  async getBySubject(subjectId, options = {}) {
    const topics = await apiClient.request(`/topics?subjectId=${encodeURIComponent(subjectId)}`, options);
    return apiClient.toFrontendList(topics, ID_FIELDS);
  },

  async save(item) {
    const { id, subjectId, name, description, order, difficulty, estimatedMinutes, prerequisites } = item;
    const payload = apiClient.toBackend(
      {
        subjectId,
        name,
        description: description ?? '',
        order,
        difficulty: difficulty || null,
        estimatedMinutes: estimatedMinutes === '' || estimatedMinutes == null ? null : Number(estimatedMinutes),
        prerequisites: prerequisites || null,
      },
      ['subjectId'],
    );
    const saved = id
      ? await apiClient.request(`/topics/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(payload) })
      : await apiClient.request('/topics', { method: 'POST', body: JSON.stringify(payload) });
    return apiClient.toFrontend(saved, ID_FIELDS);
  },

  async remove(id) {
    await apiClient.request(`/topics/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
};
