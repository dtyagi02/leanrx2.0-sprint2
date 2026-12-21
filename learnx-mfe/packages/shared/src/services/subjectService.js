// Everything about reading and writing Subjects.
// Talks to GET/POST/PUT/DELETE /api/subjects on the LearnX backend.

import { apiClient } from './apiClient.js';

function buildSubjectQuery({ q, search, difficulty, page, limit } = {}) {
  const params = new URLSearchParams();
  if (q != null && String(q).trim()) params.set('q', String(q).trim());
  if (search != null && String(search).trim()) params.set('search', String(search).trim());
  if (difficulty != null && String(difficulty).trim()) params.set('difficulty', String(difficulty).trim());
  if (page != null) params.set('page', String(page));
  if (limit != null) params.set('limit', String(limit));
  const query = params.toString();
  return query ? `?${query}` : '';
}

export const subjectService = {
  async getAll(options = {}) {
    const response = await apiClient.request('/subjects', options);
    const items = Array.isArray(response) ? response : response?.items || [];
    return apiClient.toFrontendList(items);
  },

  async getAllAdmin(options = {}) {
    const response = await apiClient.request('/admin/subjects', options);
    const items = Array.isArray(response) ? response : response?.items || [];
    return apiClient.toFrontendList(items);
  },

  async search(filters = {}, options = {}) {
    const query = buildSubjectQuery(filters);
    const response = await apiClient.request(`/subjects${query}`, options);
    if (Array.isArray(response)) {
      return {
        items: apiClient.toFrontendList(response),
        pagination: null,
      };
    }
    return {
      items: apiClient.toFrontendList(response?.items || []),
      pagination: response?.pagination || null,
    };
  },

  async getById(id, options = {}) {
    try {
      const subject = await apiClient.request(`/subjects/${encodeURIComponent(id)}`, options);
      return subject ? apiClient.toFrontend(subject) : null;
    } catch (err) {
      if (err?.status === 404) return null;
      throw err;
    }
  },

  // Used to create a new record (no id) or update an existing one (has id).
  async save(item) {
    const { name, description, image, difficulty } = item;
    const payload = apiClient.toBackend({
      name,
      description: description ?? '',
      image: image || null,
      difficulty: difficulty || null,
    });
    const saved = item.id
      ? await apiClient.request(`/subjects/${encodeURIComponent(item.id)}`, { method: 'PUT', body: JSON.stringify(payload) })
      : await apiClient.request('/subjects', { method: 'POST', body: JSON.stringify(payload) });
    return apiClient.toFrontend(saved);
  },

  async remove(id) {
    await apiClient.request(`/subjects/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async setArchived(id, archived) {
    const updated = await apiClient.request(`/admin/subjects/${encodeURIComponent(id)}/archive`, {
      method: 'PATCH',
      body: JSON.stringify({ archived: Boolean(archived) }),
    });
    return apiClient.toFrontend(updated);
  },
};
