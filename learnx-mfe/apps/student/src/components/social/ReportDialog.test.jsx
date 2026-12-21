import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { PostCard } from './PostCard.jsx';
import { CommentItem } from './CommentItem.jsx';

vi.mock('@shared/services/socialService.js', () => ({
  socialService: {
    submitReport: vi.fn(),
  },
}));

import { socialService } from '@shared/services/socialService.js';

const POST_ID = '11111111-1111-4111-8111-111111111111';
const COMMENT_ID = '22222222-2222-4222-8222-222222222222';
const REPLY_ID = '33333333-3333-4333-8333-333333333333';

function makePost(overrides = {}) {
  return {
    id: POST_ID,
    scope: 'GENERAL',
    subjectId: null,
    subject: null,
    author: { id: '65f1a2b3c4d5e6f7a8b9c0bb', username: 'bob_sql', name: 'Bob SQL' },
    title: 'Peer Post Title',
    body: 'Peer post content stays visible after reporting.',
    likesCount: 0,
    commentsCount: 0,
    likedByMe: false,
    isAuthor: false,
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-20T10:00:00.000Z',
    ...overrides,
  };
}

function makeComment(overrides = {}) {
  return {
    id: COMMENT_ID,
    postId: POST_ID,
    parentCommentId: null,
    author: { id: '65f1a2b3c4d5e6f7a8b9c0bb', username: 'bob_sql', name: 'Bob SQL' },
    body: 'Peer comment body',
    isDeleted: false,
    isAuthor: false,
    canReply: true,
    replies: [
      {
        id: REPLY_ID,
        postId: POST_ID,
        parentCommentId: COMMENT_ID,
        author: { id: '65f1a2b3c4d5e6f7a8b9c0cc', username: 'carol_js', name: 'Carol JS' },
        body: 'Peer reply body',
        isDeleted: false,
        isAuthor: false,
        canReply: false,
        createdAt: '2026-12-20T10:06:00.000Z',
        updatedAt: '2026-12-20T10:06:00.000Z',
      },
    ],
    createdAt: '2026-12-20T10:05:00.000Z',
    updatedAt: '2026-12-20T10:05:00.000Z',
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe('Student Social Content Reporting (PostCard, CommentItem & ReportDialog)', () => {
  it('hides Report action on own posts and comments, shows on peer content including archived subjects', () => {
    const { rerender } = render(
      <MemoryRouter>
        <PostCard post={makePost({ isAuthor: true })} />
      </MemoryRouter>
    );
    expect(screen.queryByRole('button', { name: 'Report' })).not.toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <PostCard
          post={makePost({
            isAuthor: false,
            scope: 'SUBJECT',
            subjectId: '65f1a2b3c4d5e6f7a8b9c0d1',
            subject: { id: '65f1a2b3c4d5e6f7a8b9c0d1', name: 'Archived Java', isArchived: true },
          })}
        />
      </MemoryRouter>
    );
    expect(screen.getByRole('button', { name: 'Report' })).toBeInTheDocument();

    render(
      <MemoryRouter>
        <CommentItem
          comment={makeComment({
            isAuthor: true,
            replies: [
              {
                ...makeComment().replies[0],
                isAuthor: true,
              },
            ],
          })}
          onCreateReply={vi.fn()}
          onEditComment={vi.fn()}
          onDeleteComment={vi.fn()}
        />
      </MemoryRouter>
    );
    // Only the archived peer post has Report (1 button total); own comment and own reply have none
    expect(screen.getAllByRole('button', { name: 'Report' })).toHaveLength(1);
  });

  it('validates reason, prevents duplicate submissions, submits POST report, and keeps content visible', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <PostCard post={makePost()} />
      </MemoryRouter>
    );

    await user.click(screen.getByRole('button', { name: 'Report' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Report post' })).toBeInTheDocument();

    // Missing reason validation
    await user.click(within(dialog).getByRole('button', { name: 'Submit Report' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Please select a report reason.');
    expect(socialService.submitReport).not.toHaveBeenCalled();

    let resolveSubmit;
    socialService.submitReport.mockImplementationOnce(
      () => new Promise((resolve) => { resolveSubmit = resolve; })
    );

    await user.selectOptions(within(dialog).getByLabelText('Reason'), 'HARASSMENT');
    await user.type(
      within(dialog).getByLabelText('Additional details (optional)'),
      'Hostile message toward learners'
    );

    const submitBtn = within(dialog).getByRole('button', { name: 'Submit Report' });
    await user.click(submitBtn);

    // Button disabled during in-flight request; second click ignored
    expect(within(dialog).getByRole('button', { name: 'Submitting...' })).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: 'Submitting...' }));
    expect(socialService.submitReport).toHaveBeenCalledTimes(1);
    expect(socialService.submitReport).toHaveBeenCalledWith({
      targetType: 'POST',
      targetId: POST_ID,
      reason: 'HARASSMENT',
      details: 'Hostile message toward learners',
    });

    resolveSubmit({
      id: '99999999-9999-4999-8999-999999999999',
      targetType: 'POST',
      targetId: POST_ID,
      reason: 'HARASSMENT',
      status: 'PENDING',
    });

    expect(await within(dialog).findByRole('status')).toHaveTextContent('Report submitted.');
    await user.click(within(dialog).getByRole('button', { name: 'Done' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // Reported post must remain visible in UI (no optimistic hiding/removal)
    expect(screen.getByText('Peer Post Title')).toBeInTheDocument();
    expect(screen.getByText('Peer post content stays visible after reporting.')).toBeInTheDocument();
  });

  it('handles 409 duplicate, 403/404 neutral errors, cancellation, and comment/reply target reporting', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <CommentItem
          comment={makeComment()}
          onCreateReply={vi.fn()}
          onEditComment={vi.fn()}
          onDeleteComment={vi.fn()}
        />
      </MemoryRouter>
    );

    const reportButtons = screen.getAllByRole('button', { name: 'Report' });
    expect(reportButtons).toHaveLength(2); // top comment + peer reply

    // Cancel closes dialog without calling service
    await user.click(reportButtons[0]);
    let dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(socialService.submitReport).not.toHaveBeenCalled();

    // Re-open on reply -> 409 duplicate error
    await user.click(reportButtons[1]);
    dialog = await screen.findByRole('dialog');
    const dupErr = Object.assign(new Error('You have already reported this content'), { status: 409 });
    socialService.submitReport.mockRejectedValueOnce(dupErr);

    await user.selectOptions(within(dialog).getByLabelText('Reason'), 'SPAM');
    await user.click(within(dialog).getByRole('button', { name: 'Submit Report' }));
    expect(socialService.submitReport).toHaveBeenCalledWith({
      targetType: 'COMMENT',
      targetId: REPLY_ID,
      reason: 'SPAM',
      details: '',
    });
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'You have already reported this content'
    );

    // 404 returns neutral safe message without revealing hidden/deleted existence
    const notFoundErr = Object.assign(new Error('Comment not found'), { status: 404 });
    socialService.submitReport.mockRejectedValueOnce(notFoundErr);
    await user.click(within(dialog).getByRole('button', { name: 'Submit Report' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'This content is no longer available.'
    );

    // 403 returns safe permission error
    const forbiddenErr = Object.assign(new Error('Active enrollment in this subject is required'), {
      status: 403,
    });
    socialService.submitReport.mockRejectedValueOnce(forbiddenErr);
    await user.click(within(dialog).getByRole('button', { name: 'Submit Report' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'You do not have permission to report this content.'
    );
  });
});
