import { apiClient } from './apiClient.js';

function buildQueryString(params = {}) {
  const searchParams = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null) return;
    const str = String(value).trim();
    if (!str) return;
    searchParams.set(key, str);
  });
  const encoded = searchParams.toString();
  return encoded ? `?${encoded}` : '';
}

function normalizeCursorPage(data) {
  return {
    items: Array.isArray(data?.items) ? data.items.map((item) => apiClient.toFrontend(item)) : [],
    nextCursor: data?.nextCursor ?? null,
    hasNextPage: Boolean(data?.hasNextPage),
  };
}

export const socialService = {
  async getMyProfile() {
    const profile = await apiClient.request('/social/profiles/me');
    return apiClient.toFrontend(profile);
  },

  async updateMyProfile(payload) {
    const updated = await apiClient.request('/social/profiles/me', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return apiClient.toFrontend(updated);
  },

  async getProfile(studentId) {
    const profile = await apiClient.request(`/social/profiles/${encodeURIComponent(studentId)}`);
    return apiClient.toFrontend(profile);
  },

  async searchProfiles({ q, limit, cursor } = {}) {
    const qs = buildQueryString({ q, limit, cursor });
    const data = await apiClient.request(`/social/profiles/search${qs}`);
    return normalizeCursorPage(data);
  },

  async followStudent(studentId) {
    const res = await apiClient.request(`/social/follows/${encodeURIComponent(studentId)}`, {
      method: 'POST',
    });
    return apiClient.toFrontend(res, ['followingStudentId']);
  },

  async unfollowStudent(studentId) {
    const res = await apiClient.request(`/social/follows/${encodeURIComponent(studentId)}`, {
      method: 'DELETE',
    });
    return apiClient.toFrontend(res, ['followingStudentId']);
  },

  async getFollowers(studentId, { limit, cursor } = {}) {
    const qs = buildQueryString({ limit, cursor });
    const data = await apiClient.request(
      `/social/follows/${encodeURIComponent(studentId)}/followers${qs}`
    );
    return normalizeCursorPage(data);
  },

  async getFollowing(studentId, { limit, cursor } = {}) {
    const qs = buildQueryString({ limit, cursor });
    const data = await apiClient.request(
      `/social/follows/${encodeURIComponent(studentId)}/following${qs}`
    );
    return normalizeCursorPage(data);
  },
};
