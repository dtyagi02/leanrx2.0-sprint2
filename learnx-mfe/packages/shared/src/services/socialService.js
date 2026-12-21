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

  async createPost({ scope, subjectId = null, title, body }) {
    const post = await apiClient.request('/social/posts', {
      method: 'POST',
      body: JSON.stringify({ scope, subjectId, title, body }),
    });
    return apiClient.toFrontend(post, ['subjectId']);
  },

  async listPosts({ feed = 'general', subjectId, authorId, q, limit, cursor } = {}) {
    const qs = buildQueryString({ feed, subjectId, authorId, q, limit, cursor });
    const data = await apiClient.request(`/social/posts${qs}`);
    return {
      items: Array.isArray(data?.items)
        ? data.items.map((item) => apiClient.toFrontend(item, ['subjectId']))
        : [],
      nextCursor: data?.nextCursor ?? null,
      hasNextPage: Boolean(data?.hasNextPage),
    };
  },

  async getPost(postId) {
    const post = await apiClient.request(`/social/posts/${encodeURIComponent(postId)}`);
    return apiClient.toFrontend(post, ['subjectId']);
  },

  async updatePost(postId, payload) {
    const post = await apiClient.request(`/social/posts/${encodeURIComponent(postId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return apiClient.toFrontend(post, ['subjectId']);
  },

  async deletePost(postId) {
    return apiClient.request(`/social/posts/${encodeURIComponent(postId)}`, {
      method: 'DELETE',
    });
  },

  async listComments(postId, { limit, cursor } = {}) {
    const qs = buildQueryString({ limit, cursor });
    const data = await apiClient.request(
      `/social/posts/${encodeURIComponent(postId)}/comments${qs}`
    );
    return {
      items: Array.isArray(data?.items) ? data.items : [],
      nextCursor: data?.nextCursor ?? null,
      hasNextPage: Boolean(data?.hasNextPage),
    };
  },

  async createComment(postId, { body }) {
    return apiClient.request(`/social/posts/${encodeURIComponent(postId)}/comments`, {
      method: 'POST',
      body: JSON.stringify({ body }),
    });
  },

  async createReply(commentId, { body }) {
    return apiClient.request(`/social/comments/${encodeURIComponent(commentId)}/replies`, {
      method: 'POST',
      body: JSON.stringify({ body }),
    });
  },

  async updateComment(commentId, { body }) {
    return apiClient.request(`/social/comments/${encodeURIComponent(commentId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ body }),
    });
  },

  async deleteComment(commentId) {
    return apiClient.request(`/social/comments/${encodeURIComponent(commentId)}`, {
      method: 'DELETE',
    });
  },

  async likePost(postId) {
    return apiClient.request(`/social/posts/${encodeURIComponent(postId)}/like`, {
      method: 'PUT',
    });
  },

  async unlikePost(postId) {
    return apiClient.request(`/social/posts/${encodeURIComponent(postId)}/like`, {
      method: 'DELETE',
    });
  },

  async submitReport({ targetType, targetId, reason, details = '' }) {
    const payload = {
      targetType,
      targetId,
      reason,
    };
    const trimmedDetails = String(details ?? '').trim();
    if (trimmedDetails) {
      payload.details = trimmedDetails;
    }
    return apiClient.request('/social/reports', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
};
