import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { moderationService } from './moderationService.js';

const REPORT_ID = '11111111-1111-4111-8111-111111111111';
const POST_ID = '22222222-2222-4222-8222-222222222222';
const COMMENT_ID = '33333333-3333-4333-8333-333333333333';

describe('moderationService', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    global.fetch = vi.fn();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('lists and filters moderation reports with cursor pagination', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({
          items: [{ id: REPORT_ID, status: 'PENDING', targetType: 'POST' }],
          countsByStatus: { PENDING: 1, UNDER_REVIEW: 0, RESOLVED_ACTION_TAKEN: 0, DISMISSED: 0 },
          nextCursor: 'cursor_r1',
          hasNextPage: true,
        }),
    });

    const page = await moderationService.listReports({
      status: 'PENDING',
      targetType: 'POST',
      reason: 'SPAM',
      from: '2026-12-01',
      to: '2026-12-31',
      limit: 20,
    });

    const url = global.fetch.mock.calls[0][0];
    expect(url).toContain(
      '/admin/moderation/reports?status=PENDING&targetType=POST&reason=SPAM&from=2026-12-01&to=2026-12-31&limit=20'
    );
    expect(page.hasNextPage).toBe(true);
    expect(page.countsByStatus.PENDING).toBe(1);
  });

  it('fetches report details and transitions reports & content states cleanly', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ id: REPORT_ID, status: 'PENDING' }),
    });
    const detail = await moderationService.getReportById(REPORT_ID);
    expect(detail.id).toBe(REPORT_ID);

    global.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ report: { id: REPORT_ID, status: 'RESOLVED_ACTION_TAKEN' } }),
    });
    await moderationService.reviewReport(REPORT_ID, {
      status: 'RESOLVED_ACTION_TAKEN',
      contentAction: 'HIDE_CONTENT',
      resolutionNote: '  Violates policy  ',
      expectedReportStatus: 'PENDING',
      expectedModerationStatus: 'ACTIVE',
    });
    expect(global.fetch).toHaveBeenLastCalledWith(
      expect.stringContaining(`/admin/moderation/reports/${REPORT_ID}`),
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({
          status: 'RESOLVED_ACTION_TAKEN',
          contentAction: 'HIDE_CONTENT',
          resolutionNote: 'Violates policy',
          expectedReportStatus: 'PENDING',
          expectedModerationStatus: 'ACTIVE',
        }),
      })
    );

    global.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ targetId: POST_ID, moderationStatus: 'HIDDEN' }),
    });
    await moderationService.moderatePost(POST_ID, {
      action: 'HIDE_CONTENT',
      reason: '  Spam link  ',
      expectedModerationStatus: 'ACTIVE',
    });
    expect(global.fetch).toHaveBeenLastCalledWith(
      expect.stringContaining(`/admin/moderation/posts/${POST_ID}`),
      expect.objectContaining({ method: 'PATCH' })
    );

    global.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ targetId: COMMENT_ID, moderationStatus: 'REMOVED' }),
    });
    await moderationService.moderateComment(COMMENT_ID, {
      action: 'REMOVE_CONTENT',
      reason: 'Harassment',
      expectedModerationStatus: 'HIDDEN',
    });
    expect(global.fetch).toHaveBeenLastCalledWith(
      expect.stringContaining(`/admin/moderation/comments/${COMMENT_ID}`),
      expect.objectContaining({ method: 'PATCH' })
    );
  });

  it('lists read-only audit logs with filters and pagination', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ items: [{ id: 'a1', action: 'HIDE_CONTENT' }], nextCursor: null, hasNextPage: false }),
    });
    const res = await moderationService.listAuditLogs({ targetType: 'COMMENT', action: 'REMOVE_CONTENT', limit: 20 });
    expect(global.fetch).toHaveBeenLastCalledWith(
      expect.stringContaining('/admin/moderation/audit-logs?targetType=COMMENT&action=REMOVE_CONTENT&limit=20'),
      expect.objectContaining({ credentials: 'include' })
    );
    expect(res.items).toHaveLength(1);
  });
});
