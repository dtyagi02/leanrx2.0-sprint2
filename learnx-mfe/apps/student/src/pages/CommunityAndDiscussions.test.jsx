import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'react-redux';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { createStudentStore } from '../store/store.js';
import { CommunityFeedPage } from './CommunityFeedPage.jsx';
import { SubjectDiscussionsPage } from './SubjectDiscussionsPage.jsx';
import { PostDetailPage } from './PostDetailPage.jsx';

vi.mock('@shared/services/socialService.js', () => ({
  socialService: {
    listPosts: vi.fn(),
    createPost: vi.fn(),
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

vi.mock('@shared/services/subjectService.js', () => ({
  subjectService: {
    getById: vi.fn(),
  },
}));

import { socialService } from '@shared/services/socialService.js';
import { subjectService } from '@shared/services/subjectService.js';

const SUBJECT_ID = '65f1a2b3c4d5e6f7a8b9c0d1';
const POST_1 = '11111111-1111-4111-8111-111111111111';
const POST_2 = '22222222-2222-4222-8222-222222222222';

function makePost(overrides = {}) {
  return {
    id: POST_1,
    scope: 'GENERAL',
    subjectId: null,
    subject: null,
    author: {
      id: '65f1a2b3c4d5e6f7a8b9c0aa',
      username: 'alice_dev',
      name: 'Alice Dev',
    },
    title: 'General Community Post',
    body: 'First body text',
    likesCount: 0,
    commentsCount: 0,
    likedByMe: false,
    isAuthor: true,
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-20T10:00:00.000Z',
    ...overrides,
  };
}

describe('Phase 3 Student Community, Subject Discussions & Post Detail Pages', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('renders empty state, validates composer, publishes, edits, and soft-deletes general posts', async () => {
    const user = userEvent.setup();
    socialService.listPosts.mockResolvedValueOnce({
      items: [],
      nextCursor: null,
      hasNextPage: false,
    });

    const store = createStudentStore();
    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/student/community']}>
          <Routes>
            <Route path="/student/community" element={<CommunityFeedPage />} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    expect(await screen.findByText('No community posts yet')).toBeInTheDocument();

    // Validation rejects empty title
    await user.click(screen.getByRole('button', { name: 'Publish Post' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Title is required');

    // Create post
    socialService.createPost.mockResolvedValueOnce(makePost({ id: POST_1, title: 'Created Post', body: 'Created body' }));
    await user.type(screen.getByLabelText('Title'), 'Created Post');
    await user.type(screen.getByLabelText('Body'), 'Created body');
    await user.click(screen.getByRole('button', { name: 'Publish Post' }));

    expect(await screen.findByText('Created Post')).toBeInTheDocument();

    // Edit post inline
    socialService.updatePost.mockResolvedValueOnce(
      makePost({ id: POST_1, title: 'Edited Title', body: 'Edited body' })
    );
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const editTitleInput = screen.getByLabelText('Title', { selector: `#edit-title-${POST_1}` });
    await user.clear(editTitleInput);
    await user.type(editTitleInput, 'Edited Title');
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));

    expect(await screen.findByText('Edited Title')).toBeInTheDocument();

    // Delete post inline
    socialService.deletePost.mockResolvedValueOnce({ id: POST_1, deleted: true });
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Confirm Delete' }));

    await waitFor(() => {
      expect(screen.queryByText('Edited Title')).not.toBeInTheDocument();
    });
  });

  it('loads more community posts with cursor pagination and handles API failure retry', async () => {
    const user = userEvent.setup();
    socialService.listPosts
      .mockRejectedValueOnce(new Error('Network offline'))
      .mockResolvedValueOnce({
        items: [makePost({ id: POST_1, title: 'Post One' })],
        nextCursor: 'cursor-1',
        hasNextPage: true,
      })
      .mockResolvedValueOnce({
        items: [makePost({ id: POST_2, title: 'Post Two' })],
        nextCursor: null,
        hasNextPage: false,
      });

    const store = createStudentStore();
    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/student/community']}>
          <Routes>
            <Route path="/student/community" element={<CommunityFeedPage />} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    expect(await screen.findByText('Unable to connect to LearnX API')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('Post One')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Post Two')).toBeInTheDocument();
    expect(socialService.listPosts).toHaveBeenLastCalledWith({
      feed: 'general',
      subjectId: undefined,
      limit: 20,
      cursor: 'cursor-1',
    });
  });

  it('renders enrollment-required state when subject discussion returns 403', async () => {
    const forbiddenErr = Object.assign(new Error('Active enrollment in this subject is required'), {
      status: 403,
    });
    socialService.listPosts.mockRejectedValueOnce(forbiddenErr);
    subjectService.getById.mockResolvedValueOnce({ id: SUBJECT_ID, name: 'Restricted Course', isArchived: false });

    const store = createStudentStore();
    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={[`/student/subjects/${SUBJECT_ID}/discussions`]}>
          <Routes>
            <Route
              path="/student/subjects/:subjectId/discussions"
              element={<SubjectDiscussionsPage />}
            />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    expect(await screen.findByText('Enrollment required')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Post to Course' })).not.toBeInTheDocument();
  });

  it('renders archived subject discussions in read-only mode with historical posts preserved', async () => {
    subjectService.getById.mockResolvedValueOnce({
      id: SUBJECT_ID,
      name: 'Archived Java',
      isArchived: true,
    });
    socialService.listPosts.mockResolvedValueOnce({
      items: [
        makePost({
          id: POST_1,
          scope: 'SUBJECT',
          subjectId: SUBJECT_ID,
          subject: { id: SUBJECT_ID, name: 'Archived Java', isArchived: true },
          title: 'Historical Thread',
          body: 'Still readable!',
          isAuthor: true,
        }),
      ],
      nextCursor: null,
      hasNextPage: false,
    });

    const store = createStudentStore();
    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={[`/student/subjects/${SUBJECT_ID}/discussions`]}>
          <Routes>
            <Route
              path="/student/subjects/:subjectId/discussions"
              element={<SubjectDiscussionsPage />}
            />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    expect(await screen.findByText('Historical Thread')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Archived Subject (Read-only)');
    expect(screen.queryByRole('button', { name: 'Post to Course' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
  });

  it('renders single PostDetailPage and navigates back after author soft-deletion', async () => {
    const user = userEvent.setup();
    socialService.getPost.mockResolvedValueOnce(
      makePost({
        id: POST_1,
        scope: 'SUBJECT',
        subjectId: SUBJECT_ID,
        subject: { id: SUBJECT_ID, name: 'Java', isArchived: false },
        title: 'Detail Thread',
        body: 'Full body content',
      })
    );
    socialService.deletePost.mockResolvedValueOnce({ id: POST_1, deleted: true });
    socialService.listComments.mockResolvedValue({ items: [], nextCursor: null, hasNextPage: false });
    socialService.listPosts.mockResolvedValue({ items: [], nextCursor: null, hasNextPage: false });
    subjectService.getById.mockResolvedValue({ id: SUBJECT_ID, name: 'Java', isArchived: false });

    const store = createStudentStore();
    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={[`/student/posts/${POST_1}`]}>
          <Routes>
            <Route path="/student/posts/:postId" element={<PostDetailPage />} />
            <Route
              path="/student/subjects/:subjectId/discussions"
              element={<SubjectDiscussionsPage />}
            />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    expect(await screen.findByText('Full body content')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Confirm Delete' }));

    expect(await screen.findByText('No discussions yet')).toBeInTheDocument();
  });
});
