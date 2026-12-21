// Everything about reading and writing learning Resources.
// Talks to GET/POST/PUT/DELETE /api/resources on the LearnX backend.

import { apiClient } from './apiClient.js';

const ID_FIELDS = ['id', 'topicId'];

export const resourceService = {
  async getAll(options = {}) {
    const resources = await apiClient.request('/resources', options);
    return apiClient.toFrontendList(resources, ID_FIELDS);
  },

  async getById(id, options = {}) {
    const resource = await apiClient.request(`/resources/${encodeURIComponent(id)}`, options);
    return resource ? apiClient.toFrontend(resource, ID_FIELDS) : null;
  },

  async getByTopic(topicId, options = {}) {
    const resources = await apiClient.request(`/resources?topicId=${encodeURIComponent(topicId)}`, options);
    return apiClient.toFrontendList(resources, ID_FIELDS);
  },

  async save(item) {
    const { id, topicId, title, description, type, url, estimatedMinutes } = item;
    const payload = apiClient.toBackend(
      {
        topicId,
        title,
        description: description ?? '',
        type: type || null,
        url,
        estimatedMinutes: estimatedMinutes === '' || estimatedMinutes == null ? null : Number(estimatedMinutes),
      },
      ['topicId'],
    );
    const saved = id
      ? await apiClient.request(`/resources/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(payload) })
      : await apiClient.request('/resources', { method: 'POST', body: JSON.stringify(payload) });
    return apiClient.toFrontend(saved, ID_FIELDS);
  },

  async remove(id) {
    await apiClient.request(`/resources/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
};
