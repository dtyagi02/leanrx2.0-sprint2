import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import AdminApp from '../AdminApp.jsx';
import { ModerationQueuePage } from './ModerationQueuePage.jsx';

vi.mock('@shared/useAuth.js', () => ({
  useAuth: vi.fn(),
}));
vi.mock('@shared/services/moderationService.js', () => ({
  moderationService: {
    listReports: vi.fn(),
    getReportById: vi.fn(),
    reviewReport: vi.fn(),
    moderatePost: vi.fn(),
    moderateComment: vi.fn(),
    listAuditLogs: vi.fn(),
  },
}));
vi.mock('@shared/services/subjectService.js', () => ({
  subjectService: { getAll: vi.fn().mockResolvedValue([]), getAllAdmin: vi.fn().mockResolvedValue([]) },
}));
vi.mock('@shared/services/studentService.js', () => ({
  studentService: { getAll: vi.fn().mockResolvedValue([]), getMetrics: vi.fn().mockResolvedValue({}), getReports: vi.fn().mockResolvedValue({}) },
}));
vi.mock('@shared/services/topicService.js', () => ({
  topicService: { getAll: vi.fn().mockResolvedValue([]) },
}));
vi.mock('@shared/services/questionService.js', () => ({
  questionService: { getAll: vi.fn().mockResolvedValue([]) },
}));
vi.mock('@shared/services/resourceService.js', () => ({
  resourceService: { getAll: vi.fn().mockResolvedValue([]) },
}));
vi.mock('@shared/useApiStatus.js', () => ({
  useApiStatus: () => true,
}));

import { useAuth } from '@shared/useAuth.js';
import { moderationService } from '@shared/services/moderationService.js';

const REPORT_1 = '11111111-1111-4111-8111-111111111111';
const REPORT_2 = '22222222-2222-4222-8222-222222222222';
const POST_ID = '33333333-3333-4333-8333-333333333333';

function makeQueueItem(overrides = {}) {
  return {
    id: REPORT_1,
    targetType: 'POST',
    targetId: POST_ID,
    reason: 'HARASSMENT',
    details: 'Reported offensive language',
    status: 'PENDING',
    reporter: { id: '65f1a2b3c4d5e6f7a8b9c0aa', username: 'alice_dev', name: 'Alice Dev' },
    targetAuthor: { id: '65f1a2b3c4d5e6f7a8b9c0bb', username: 'bob_sql', name: 'Bob SQL' },
    subject: null,
    targetPreview: 'Post title — Offending body text',
    targetModerationStatus: 'ACTIVE',
    targetDeletedAt: null,
    createdAt: '2026-12-21T10:00:00.000Z',
    updatedAt: '2026-12-21T10:00:00.000Z',
    ...overrides,
  };
}

function makeReportDetail(overrides = {}) {
  return {
    id: REPORT_1,
    targetType: 'POST',
    targetId: POST_ID,
    reason: 'HARASSMENT',
    details: 'Reported offensive language',
    status: 'PENDING',
    resolutionNote: '',
    reviewedBy: null,
    reviewedAt: null,
    createdAt: '2026-12-21T10:00:00.000Z',
    updatedAt: '2026-12-21T10:00:00.000Z',
    reporter: { id: '65f1a2b3c4d5e6f7a8b9c0aa', username: 'alice_dev', name: 'Alice Dev' },
    target: {
      id: POST_ID,
      type: 'POST',
      title: 'Reported Post Title',
      body: 'Full reported post body for review',
      scope: 'GENERAL',
      moderationStatus: 'ACTIVE',
      moderatedAt: null,
      moderationReason: '',
      deletedAt: null,
      parentCommentId: null,
      parentPostId: POST_ID,
      parentPostTitle: 'Reported Post Title',
      author: { id: '65f1a2b3c4d5e6f7a8b9c0bb', username: 'bob_sql', name: 'Bob SQL' },
      subject: null,
    },
    auditHistory: [],
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe('Admin Moderation Route Protection, Queue, Actions & Audit Logs', () => {
  it('hides Moderation nav from non-moderator ADMIN and blocks direct /moderation route access', () => {
    useAuth.mockReturnValue({
      user: { id: 'a1', username: 'plain_admin', role: 'ADMIN', canModerateSocial: false },
      loading: false,
      signIn: vi.fn(),
      signOut: vi.fn(),
    });

    render(
      <MemoryRouter initialEntries={['/moderation']}>
        <AdminApp />
      </MemoryRouter>
    );

    expect(screen.queryByRole('link', { name: 'Moderation' })).not.toBeInTheDocument();
    expect(screen.getByText('Designated Social Moderator permissions required')).toBeInTheDocument();
    expect(moderationService.listReports).not.toHaveBeenCalled();
  });

  it('blocks STUDENT users from accessing moderation routes', () => {
    useAuth.mockReturnValue({
      user: { id: 's1', username: 'stud_user', role: 'STUDENT' },
      loading: false,
      signIn: vi.fn(),
      signOut: vi.fn(),
    });

    render(
      <MemoryRouter initialEntries={['/moderation']}>
        <AdminApp />
      </MemoryRouter>
    );

    expect(screen.getByText('Admin permissions required')).toBeInTheDocument();
    expect(moderationService.listReports).not.toHaveBeenCalled();
  });

  it('allows designated social moderator to see Moderation nav and access queue via routing', async () => {
    useAuth.mockReturnValue({
      user: { id: 'm1', username: 'social_mod', role: 'ADMIN', canModerateSocial: true },
      loading: false,
      signIn: vi.fn(),
      signOut: vi.fn(),
    });
    moderationService.listReports.mockResolvedValueOnce({
      items: [makeQueueItem()],
      countsByStatus: { PENDING: 1, UNDER_REVIEW: 0, RESOLVED_ACTION_TAKEN: 0, DISMISSED: 0 },
      nextCursor: null,
      hasNextPage: false,
    });

    render(
      <MemoryRouter initialEntries={['/moderation']}>
        <AdminApp />
      </MemoryRouter>
    );

    expect(screen.getByRole('link', { name: 'Moderation' })).toBeInTheDocument();
    expect(await screen.findByText('Post title — Offending body text')).toBeInTheDocument();
  });

  it('supports filtering, pagination, empty state, and retry error recovery on ModerationQueuePage', async () => {
    const user = userEvent.setup();
    moderationService.listReports
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValueOnce({
        items: [makeQueueItem()],
        countsByStatus: { PENDING: 2, UNDER_REVIEW: 0, RESOLVED_ACTION_TAKEN: 0, DISMISSED: 0 },
        nextCursor: 'rep_cursor_1',
        hasNextPage: true,
      })
      .mockResolvedValueOnce({
        items: [makeQueueItem({ id: REPORT_2, targetPreview: 'Second page report' })],
        countsByStatus: { PENDING: 2, UNDER_REVIEW: 0, RESOLVED_ACTION_TAKEN: 0, DISMISSED: 0 },
        nextCursor: null,
        hasNextPage: false,
      })
      .mockResolvedValueOnce({
        items: [],
        countsByStatus: { PENDING: 2, UNDER_REVIEW: 0, RESOLVED_ACTION_TAKEN: 0, DISMISSED: 0 },
        nextCursor: null,
        hasNextPage: false,
      });

    render(<ModerationQueuePage />);

    expect(await screen.findByText('Unable to connect to LearnX API')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('Post title — Offending body text')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Load more reports' }));
    expect(await screen.findByText('Second page report')).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Report status'), 'DISMISSED');
    await user.selectOptions(screen.getByLabelText('Target type'), 'COMMENT');
    await user.click(screen.getByRole('button', { name: 'Apply Filters' }));

    expect(moderationService.listReports).toHaveBeenLastCalledWith({
      status: 'DISMISSED',
      targetType: 'COMMENT',
      reason: undefined,
      from: undefined,
      to: undefined,
      limit: 20,
      cursor: null,
    });
    expect(await screen.findByText('No reports match your filters')).toBeInTheDocument();
  });

  it('executes valid report lifecycle transitions, direct hide/restore/remove with confirmation, and hides restore on REMOVED content', async () => {
    const user = userEvent.setup();
    moderationService.listReports.mockResolvedValue({
      items: [makeQueueItem()],
      countsByStatus: { PENDING: 1, UNDER_REVIEW: 0, RESOLVED_ACTION_TAKEN: 0, DISMISSED: 0 },
      nextCursor: null,
      hasNextPage: false,
    });

    render(<ModerationQueuePage />);

    moderationService.getReportById
      .mockResolvedValueOnce(makeReportDetail({ status: 'PENDING' }))
      .mockResolvedValueOnce(makeReportDetail({ status: 'UNDER_REVIEW' }))
      .mockResolvedValueOnce(
        makeReportDetail({
          status: 'UNDER_REVIEW',
          target: { ...makeReportDetail().target, moderationStatus: 'HIDDEN', moderationReason: 'Temp hide' },
        })
      )
      .mockResolvedValueOnce(
        makeReportDetail({
          status: 'UNDER_REVIEW',
          target: { ...makeReportDetail().target, moderationStatus: 'ACTIVE', moderationReason: '' },
        })
      )
      .mockResolvedValueOnce(
        makeReportDetail({
          status: 'UNDER_REVIEW',
          target: { ...makeReportDetail().target, moderationStatus: 'REMOVED', moderationReason: 'Severe abuse' },
        })
      )
      .mockResolvedValueOnce(
        makeReportDetail({
          status: 'DISMISSED',
          resolutionNote: 'Closed after direct removal',
          target: { ...makeReportDetail().target, moderationStatus: 'REMOVED', moderationReason: 'Severe abuse' },
        })
      );

    await user.click(await screen.findByRole('button', { name: 'Inspect Report' }));

    let dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Reported Post Title')).toBeInTheDocument();

    // 1. Mark Under Review
    moderationService.reviewReport.mockResolvedValueOnce({ report: { id: REPORT_1, status: 'UNDER_REVIEW' } });
    await user.click(within(dialog).getByRole('button', { name: 'Mark Under Review' }));
    expect(moderationService.reviewReport).toHaveBeenLastCalledWith(REPORT_1, {
      status: 'UNDER_REVIEW',
      contentAction: 'NONE',
      resolutionNote: '',
      expectedReportStatus: 'PENDING',
    });
    expect(await within(dialog).findByRole('status')).toHaveTextContent('UNDER_REVIEW');

    // 2. Direct Hide requires non-empty reason; handles 409 error without misleading UI
    await user.click(within(dialog).getByRole('button', { name: 'Hide Content' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('A moderation reason is required.');

    moderationService.moderatePost.mockRejectedValueOnce(new Error('Conflict: state changed'));
    await user.type(within(dialog).getByLabelText('Moderation reason'), 'Temp hide');
    await user.click(within(dialog).getByRole('button', { name: 'Hide Content' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Conflict: state changed');

    // 3. Direct Hide succeeds (report remains open UNDER_REVIEW!)
    moderationService.moderatePost.mockResolvedValueOnce({ targetId: POST_ID, moderationStatus: 'HIDDEN' });
    await user.click(within(dialog).getByRole('button', { name: 'Hide Content' }));
    expect(await within(dialog).findByRole('status')).toHaveTextContent(
      'Open reports remain open until explicitly updated'
    );

    // 4. Direct Restore succeeds (HIDDEN -> ACTIVE)
    moderationService.moderatePost.mockResolvedValueOnce({ targetId: POST_ID, moderationStatus: 'ACTIVE' });
    await user.type(within(dialog).getByLabelText('Moderation reason'), 'Verified acceptable');
    await user.click(within(dialog).getByRole('button', { name: 'Restore Content' }));
    await waitFor(() => {
      expect(within(dialog).getByRole('button', { name: 'Hide Content' })).toBeInTheDocument();
    });

    // 5. Direct Remove requires confirmation and results in terminal REMOVED (no Restore button!)
    moderationService.moderatePost.mockResolvedValueOnce({ targetId: POST_ID, moderationStatus: 'REMOVED' });
    await user.type(within(dialog).getByLabelText('Moderation reason'), 'Severe abuse');
    await user.click(within(dialog).getByRole('button', { name: 'Remove Content' }));
    expect(within(dialog).getByRole('region', { name: 'Confirm permanent content removal' })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Confirm Remove Content' }));

    await waitFor(() => {
      expect(within(dialog).getByText(/cannot be restored/i)).toBeInTheDocument();
    });
    expect(within(dialog).queryByRole('button', { name: 'Restore Content' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Hide Content' })).not.toBeInTheDocument();

    // 6. Explicitly dismiss report cleanly; closed report shows no transition controls
    moderationService.reviewReport.mockResolvedValueOnce({ report: { id: REPORT_1, status: 'DISMISSED' } });
    await user.type(within(dialog).getByLabelText('Resolution note'), 'Closed after direct removal');
    await user.click(within(dialog).getByRole('button', { name: 'Dismiss Report' }));
    await waitFor(() => {
      expect(within(dialog).getByText(/This report is closed \(DISMISSED\)/i)).toBeInTheDocument();
    });
    expect(within(dialog).queryByRole('button', { name: 'Mark Under Review' })).not.toBeInTheDocument();
  });

  it('renders read-only Audit Logs view without edit or delete controls', async () => {
    const user = userEvent.setup();
    moderationService.listReports.mockResolvedValueOnce({
      items: [],
      countsByStatus: { PENDING: 0, UNDER_REVIEW: 0, RESOLVED_ACTION_TAKEN: 0, DISMISSED: 0 },
      nextCursor: null,
      hasNextPage: false,
    });
    moderationService.listAuditLogs.mockResolvedValueOnce({
      items: [
        {
          id: 'aud-1',
          action: 'REMOVE_CONTENT',
          targetType: 'COMMENT',
          targetExternalId: '44444444-4444-4444-8444-444444444444',
          moderatorUsernameSnapshot: 'social_mod',
          previousState: 'ACTIVE',
          newState: 'REMOVED',
          reason: 'Confirmed abuse',
          targetBodySnapshot: 'Snapshot body',
          createdAt: '2026-12-21T12:00:00.000Z',
        },
      ],
      nextCursor: null,
      hasNextPage: false,
    });

    render(<ModerationQueuePage />);
    await user.click(screen.getByRole('tab', { name: 'Audit Logs' }));

    expect(await screen.findByText('REMOVE_CONTENT')).toBeInTheDocument();
    expect(screen.getByText(/Confirmed abuse/)).toBeInTheDocument();
    expect(screen.getByText('Snapshot body')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Edit/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Delete/i })).not.toBeInTheDocument();
  });

  it('resolves report via RESOLVED_ACTION_TAKEN with HIDE_CONTENT and optimistic guards', async () => {
    const user = userEvent.setup();
    moderationService.listReports.mockResolvedValue({
      items: [makeQueueItem()],
      countsByStatus: { PENDING: 1, UNDER_REVIEW: 0, RESOLVED_ACTION_TAKEN: 0, DISMISSED: 0 },
      nextCursor: null,
      hasNextPage: false,
    });
    moderationService.getReportById
      .mockResolvedValueOnce(makeReportDetail({ status: 'PENDING' }))
      .mockResolvedValueOnce(
        makeReportDetail({
          status: 'RESOLVED_ACTION_TAKEN',
          resolutionNote: 'Hidden via report workflow',
          target: { ...makeReportDetail().target, moderationStatus: 'HIDDEN' },
        })
      );
    moderationService.reviewReport.mockResolvedValueOnce({
      report: { id: REPORT_1, status: 'RESOLVED_ACTION_TAKEN' },
      targetModerationStatus: 'HIDDEN',
    });

    render(<ModerationQueuePage />);
    await user.click(await screen.findByRole('button', { name: 'Inspect Report' }));
    const dialog = await screen.findByRole('dialog');

    await user.type(within(dialog).getByLabelText('Resolution note'), 'Hidden via report workflow');
    await user.selectOptions(within(dialog).getByLabelText('Action when resolving report'), 'HIDE_CONTENT');
    await user.click(within(dialog).getByRole('button', { name: 'Resolve with Action' }));

    expect(moderationService.reviewReport).toHaveBeenCalledWith(REPORT_1, {
      status: 'RESOLVED_ACTION_TAKEN',
      contentAction: 'HIDE_CONTENT',
      resolutionNote: 'Hidden via report workflow',
      expectedReportStatus: 'PENDING',
      expectedModerationStatus: 'ACTIVE',
    });
    expect(await within(dialog).findByText(/This report is closed \(RESOLVED_ACTION_TAKEN\)/i)).toBeInTheDocument();
  });
});
