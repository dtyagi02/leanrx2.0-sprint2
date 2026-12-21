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

export const moderationService = {
  async listReports({ status, targetType, reason, from, to, limit, cursor } = {}) {
    const qs = buildQueryString({ status, targetType, reason, from, to, limit, cursor });
    const data = await apiClient.request(`/admin/moderation/reports${qs}`);
    return {
      items: Array.isArray(data?.items) ? data.items : [],
      countsByStatus: data?.countsByStatus ?? {
        PENDING: 0,
        UNDER_REVIEW: 0,
        RESOLVED_ACTION_TAKEN: 0,
        DISMISSED: 0,
      },
      nextCursor: data?.nextCursor ?? null,
      hasNextPage: Boolean(data?.hasNextPage),
    };
  },

  async getReportById(reportId) {
    return apiClient.request(`/admin/moderation/reports/${encodeURIComponent(reportId)}`);
  },

  async reviewReport(
    reportId,
    { status, contentAction = 'NONE', resolutionNote = '', expectedReportStatus, expectedModerationStatus }
  ) {
    const body = {
      status,
      contentAction,
    };
    const trimmedNote = String(resolutionNote ?? '').trim();
    if (trimmedNote) {
      body.resolutionNote = trimmedNote;
    }
    if (expectedReportStatus) {
      body.expectedReportStatus = expectedReportStatus;
    }
    if (expectedModerationStatus) {
      body.expectedModerationStatus = expectedModerationStatus;
    }
    return apiClient.request(`/admin/moderation/reports/${encodeURIComponent(reportId)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  },

  async moderatePost(postId, { action, reason, expectedModerationStatus }) {
    const body = {
      action,
      reason: String(reason ?? '').trim(),
    };
    if (expectedModerationStatus) {
      body.expectedModerationStatus = expectedModerationStatus;
    }
    return apiClient.request(`/admin/moderation/posts/${encodeURIComponent(postId)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  },

  async moderateComment(commentId, { action, reason, expectedModerationStatus }) {
    const body = {
      action,
      reason: String(reason ?? '').trim(),
    };
    if (expectedModerationStatus) {
      body.expectedModerationStatus = expectedModerationStatus;
    }
    return apiClient.request(`/admin/moderation/comments/${encodeURIComponent(commentId)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  },

  async listAuditLogs({ targetType, action, from, to, limit, cursor } = {}) {
    const qs = buildQueryString({ targetType, action, from, to, limit, cursor });
    const data = await apiClient.request(`/admin/moderation/audit-logs${qs}`);
    return {
      items: Array.isArray(data?.items) ? data.items : [],
      nextCursor: data?.nextCursor ?? null,
      hasNextPage: Boolean(data?.hasNextPage),
    };
  },
};
