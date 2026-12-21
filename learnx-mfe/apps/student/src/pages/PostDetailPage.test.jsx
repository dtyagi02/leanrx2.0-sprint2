import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'react-redux';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { createStudentStore } from '../store/store.js';
import { PostDetailPage } from './PostDetailPage.jsx';

vi.mock('@shared/services/socialService.js', () => ({
  socialService: {
    getPost: vi.fn(),
    updatePost: vi.fn(),
    deletePost: vi.fn(),
    listComments: vi.fn(),
    createComment: vi.fn(),
    createReply: vi.fn(),
    updateComment: vi.fn(),
    deleteComment: vi.fn(),
    likePost: vi.fn(),
    unlikePost: vi.fn(),
  },
}));

import { socialService } from '@shared/services/socialService.js';

const POST_ID = '11111111-1111-4111-8111-111111111111';
const COMMENT_1 = '22222222-2222-4222-8222-222222222222';
const COMMENT_2 = '33333333-3333-4333-8333-333333333333';
const REPLY_1 = '44444444-4444-4444-8444-444444444444';

function makePost(overrides = {}) {
  return {
    id: POST_ID,
    scope: 'GENERAL',
    subjectId: null,
    subject: null,
    author: { id: '65f1a2b3c4d5e6f7a8b9c0aa', username: 'alice_dev', name: 'Alice Dev' },
    title: 'Thread With Comments',
    body: 'Initial post body',
    commentsCount: 2,
    isAuthor: true,
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-20T10:00:00.000Z',
    ...overrides,
  };
}

function makeComment(overrides = {}) {
  return {
    id: COMMENT_1,
    postId: POST_ID,
    parentCommentId: null,
    author: { id: '65f1a2b3c4d5e6f7a8b9c0aa', username: 'alice_dev', name: 'Alice Dev' },
    body: 'Top-level comment',
    isDeleted: false,
    isAuthor: true,
    canReply: true,
    replies: [],
    createdAt: '2026-12-20T10:05:00.000Z',
    updatedAt: '2026-12-20T10:05:00.000Z',
    ...overrides,
  };
}

function makeReply(overrides = {}) {
  return {
    id: REPLY_1,
    postId: POST_ID,
    parentCommentId: COMMENT_1,
    author: { id: '65f1a2b3c4d5e6f7a8b9c0bb', username: 'bob_sql', name: 'Bob SQL' },
    body: 'One-level reply',
    isDeleted: false,
    isAuthor: false,
    canReply: false,
    createdAt: '2026-12-20T10:06:00.000Z',
    updatedAt: '2026-12-20T10:06:00.000Z',
    ...overrides,
  };
}

function renderPostDetail() {
  const store = createStudentStore();
  return {
    store,
    ...render(
      <Provider store={store}>
        <MemoryRouter initialEntries={[`/student/posts/${POST_ID}`]}>
          <Routes>
            <Route path="/student/posts/:postId" element={<PostDetailPage />} />
          </Routes>
        </MemoryRouter>
      </Provider>
    ),
  };
}

describe('Phase 4 PostDetailPage Comments & One-Level Replies', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('renders grouped replies beneath parent comments, enforces no reply-to-reply UI, and supports comment + reply submission', async () => {
    const user = userEvent.setup();
    socialService.getPost.mockResolvedValueOnce(makePost({ commentsCount: 2 }));
    socialService.listComments.mockResolvedValueOnce({
      items: [makeComment({ replies: [makeReply()] })],
      nextCursor: null,
      hasNextPage: false,
    });

    renderPostDetail();

    expect(await screen.findByText('Top-level comment')).toBeInTheDocument();
    const repliesRegion = screen.getByLabelText('Replies');
    expect(within(repliesRegion).getByText('One-level reply')).toBeInTheDocument();
    // Reply controls must NOT exist inside replies region (only 1 top-level Reply button exists)
    expect(within(repliesRegion).queryByRole('button', { name: /Reply/i })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Reply' })).toHaveLength(1);

    // Empty comment validation
    await user.click(screen.getByRole('button', { name: 'Post Comment' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Comment body is required');

    // Submit new top-level comment
    socialService.createComment.mockResolvedValueOnce(
      makeComment({ id: COMMENT_2, body: 'Second comment', replies: [] })
    );
    await user.type(screen.getByLabelText('Add a comment'), 'Second comment');
    await user.click(screen.getByRole('button', { name: 'Post Comment' }));
    expect(await screen.findByText('Second comment')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Comments (3)' })).toBeInTheDocument();

    // Submit a reply under the first comment
    socialService.createReply.mockResolvedValueOnce(
      makeReply({
        id: '55555555-5555-4555-8555-555555555555',
        parentCommentId: COMMENT_1,
        body: 'Nested level-1 reply',
        isAuthor: true,
      })
    );
    const replyButtons = screen.getAllByRole('button', { name: 'Reply' });
    await user.click(replyButtons[0]);
    await user.type(screen.getByLabelText('Write a reply'), 'Nested level-1 reply');
    await user.click(screen.getByRole('button', { name: 'Post Reply' }));

    expect(await screen.findByText('Nested level-1 reply')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Comments (4)' })).toBeInTheDocument();
  });

  it('respects authorship controls, rolls back failed optimistic edit/delete, and renders [deleted] parents safely', async () => {
    const user = userEvent.setup();
    socialService.getPost.mockResolvedValueOnce(makePost({ isAuthor: false, commentsCount: 2 }));
    socialService.listComments.mockResolvedValueOnce({
      items: [
        makeComment({
          id: COMMENT_1,
          isAuthor: true,
          body: 'Author editable comment',
          replies: [makeReply({ isAuthor: false, body: 'Peer reply' })],
        }),
        makeComment({
          id: COMMENT_2,
          isDeleted: true,
          isAuthor: false,
          canReply: false,
          author: null,
          body: '[deleted]',
          replies: [makeReply({ id: '66666666-6666-4666-8666-666666666666', parentCommentId: COMMENT_2, body: 'Surviving reply' })],
        }),
      ],
      nextCursor: null,
      hasNextPage: false,
    });

    renderPostDetail();

    expect(await screen.findByText('Author editable comment')).toBeInTheDocument();
    expect(screen.getByText('[deleted]')).toBeInTheDocument();
    expect(screen.getByText('Surviving reply')).toBeInTheDocument();

    // Only the authored top-level comment has Edit and Delete buttons
    expect(screen.getAllByRole('button', { name: 'Edit' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Delete' })).toHaveLength(1);

    // Failed optimistic edit rolls back body cleanly and displays error
    socialService.updateComment.mockRejectedValueOnce(new Error('Update failed on server'));
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const editBox = screen.getByLabelText('Edit comment');
    await user.clear(editBox);
    await user.type(editBox, 'Optimistic temp edit');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Update failed on server');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.getByText('Author editable comment')).toBeInTheDocument();
    });

    // Failed optimistic delete restores comment cleanly and preserves count
    socialService.deleteComment.mockRejectedValueOnce(new Error('Delete conflict'));
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Confirm Delete' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Delete conflict');
    expect(screen.getByText('Author editable comment')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Comments (2)' })).toBeInTheDocument();

    // Successful delete of top-level comment with replies converts it to [deleted]
    socialService.deleteComment.mockResolvedValueOnce({ id: COMMENT_1, deleted: true });
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Confirm Delete' }));

    await waitFor(() => {
      expect(screen.queryByText('Author editable comment')).not.toBeInTheDocument();
    });
    expect(screen.getAllByText('[deleted]')).toHaveLength(2);
    expect(screen.getByText('Peer reply')).toBeInTheDocument();
  });

  it('paginates comments with cursor pagination and handles error retry + archived read-only mode', async () => {
    const user = userEvent.setup();
    socialService.getPost.mockResolvedValueOnce(
      makePost({
        scope: 'SUBJECT',
        subjectId: '65f1a2b3c4d5e6f7a8b9c0d1',
        subject: { id: '65f1a2b3c4d5e6f7a8b9c0d1', name: 'Archived Course', isArchived: true },
        commentsCount: 2,
      })
    );
    socialService.listComments
      .mockRejectedValueOnce(new Error('Temporary outage'))
      .mockResolvedValueOnce({
        items: [makeComment({ id: COMMENT_1, body: 'Historical Comment 1' })],
        nextCursor: 'c-cursor-1',
        hasNextPage: true,
      })
      .mockResolvedValueOnce({
        items: [makeComment({ id: COMMENT_2, body: 'Historical Comment 2' })],
        nextCursor: null,
        hasNextPage: false,
      });

    renderPostDetail();

    expect(await screen.findByText('Commenting and replying are disabled for archived subjects.')).toBeInTheDocument();
    expect(await screen.findByText('Unable to connect to LearnX API')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Historical Comment 1')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reply' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Load more comments' }));
    expect(await screen.findByText('Historical Comment 2')).toBeInTheDocument();
    expect(socialService.listComments).toHaveBeenLastCalledWith(POST_ID, {
      limit: 20,
      cursor: 'c-cursor-1',
    });
  });
});
