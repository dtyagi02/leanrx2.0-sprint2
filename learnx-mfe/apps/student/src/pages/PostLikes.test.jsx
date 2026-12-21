import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'react-redux';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { createStudentStore } from '../store/store.js';
import { togglePostLikeThunk } from '../store/socialSlice.js';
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
const POST_ID = '11111111-1111-4111-8111-111111111111';

function makePost(overrides = {}) {
  return {
    id: POST_ID,
    scope: 'GENERAL',
    subjectId: null,
    subject: null,
    author: { id: '65f1a2b3c4d5e6f7a8b9c0aa', username: 'alice_dev', name: 'Alice Dev' },
    title: 'Likeable Discussion Post',
    body: 'Testing like/unlike interactions.',
    likesCount: 0,
    commentsCount: 0,
    likedByMe: false,
    isAuthor: true,
    createdAt: '2026-12-21T10:00:00.000Z',
    updatedAt: '2026-12-21T10:00:00.000Z',
    ...overrides,
  };
}

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('Social Phase 5: Post Likes & Unlikes UI & Redux State', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('optimistically likes and unlikes a post, disables during pending request, prevents duplicate rapid dispatches, and reconciles with server count', async () => {
    const user = userEvent.setup();
    const store = createStudentStore();
    const deferredLike = createDeferred();

    socialService.listPosts.mockResolvedValueOnce({
      items: [makePost({ likesCount: 2, likedByMe: false })],
      nextCursor: null,
      hasNextPage: false,
    });
    socialService.likePost.mockReturnValueOnce(deferredLike.promise);
    socialService.unlikePost.mockResolvedValueOnce({
      postId: POST_ID,
      liked: false,
      likesCount: 3,
      changed: true,
    });

    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/student/community']}>
          <Routes>
            <Route path="/student/community" element={<CommunityFeedPage />} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    const likeBtn = await screen.findByRole('button', { name: /Like\s*2/i });
    expect(likeBtn).toHaveAttribute('aria-pressed', 'false');
    expect(likeBtn).toBeEnabled();

    await user.click(likeBtn);

    // Immediate optimistic state and pending disable
    expect(likeBtn).toHaveAttribute('aria-pressed', 'true');
    expect(likeBtn).toHaveTextContent('Liked');
    expect(likeBtn).toHaveTextContent('3');
    expect(likeBtn).toBeDisabled();

    // Rapid second dispatch while pending is suppressed by createAsyncThunk condition
    await store.dispatch(togglePostLikeThunk({ postId: POST_ID, nextLiked: true }));
    expect(socialService.likePost).toHaveBeenCalledTimes(1);

    // Resolve with server count (e.g., another student liked concurrently)
    deferredLike.resolve({
      postId: POST_ID,
      liked: true,
      likesCount: 4,
      changed: true,
    });

    await waitFor(() => {
      expect(likeBtn).toBeEnabled();
      expect(likeBtn).toHaveTextContent('4');
      expect(likeBtn).toHaveAttribute('aria-pressed', 'true');
    });

    // Now unlike -> settles to 3
    await user.click(likeBtn);
    await waitFor(() => {
      expect(socialService.unlikePost).toHaveBeenCalledWith(POST_ID);
      expect(likeBtn).toHaveAttribute('aria-pressed', 'false');
      expect(likeBtn).toHaveTextContent('Like');
      expect(likeBtn).toHaveTextContent('3');
    });
  });

  it('rolls back optimistic like and unlike changes on API failure and shows an error alert', async () => {
    const user = userEvent.setup();
    const store = createStudentStore();

    socialService.listPosts.mockResolvedValueOnce({
      items: [makePost({ likesCount: 5, likedByMe: false })],
      nextCursor: null,
      hasNextPage: false,
    });
    socialService.likePost.mockRejectedValueOnce(new Error('Network unavailable'));

    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/student/community']}>
          <Routes>
            <Route path="/student/community" element={<CommunityFeedPage />} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    const likeBtn = await screen.findByRole('button', { name: /Like\s*5/i });
    await user.click(likeBtn);

    await waitFor(() => {
      expect(likeBtn).toBeEnabled();
      expect(likeBtn).toHaveAttribute('aria-pressed', 'false');
      expect(likeBtn).toHaveTextContent('Like');
      expect(likeBtn).toHaveTextContent('5');
      expect(screen.getByRole('alert')).toHaveTextContent('Network unavailable');
    });

    // Test failed unlike rollback on PostDetailPage starting liked=true, count=5
    socialService.getPost.mockResolvedValueOnce(makePost({ likesCount: 5, likedByMe: true }));
    socialService.listComments.mockResolvedValueOnce({ items: [], nextCursor: null, hasNextPage: false });
    socialService.unlikePost.mockRejectedValueOnce(new Error('Unable to remove like'));

    render(
      <Provider store={createStudentStore()}>
        <MemoryRouter initialEntries={[`/student/posts/${POST_ID}`]}>
          <Routes>
            <Route path="/student/posts/:postId" element={<PostDetailPage />} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    const detailLikeBtn = await screen.findByRole('button', { name: /Liked\s*5/i });
    await user.click(detailLikeBtn);

    await waitFor(() => {
      expect(detailLikeBtn).toHaveAttribute('aria-pressed', 'true');
      expect(detailLikeBtn).toHaveTextContent('5');
      expect(screen.getAllByRole('alert').some((el) => el.textContent.includes('Unable to remove like'))).toBe(true);
    });
  });

  it('synchronizes post like state in Redux across CommunityFeedPage and PostDetailPage without stale UI', async () => {
    const user = userEvent.setup();
    const store = createStudentStore();

    socialService.listPosts.mockResolvedValue({
      items: [makePost({ likesCount: 0, likedByMe: false })],
      nextCursor: null,
      hasNextPage: false,
    });
    socialService.getPost.mockResolvedValueOnce(makePost({ likesCount: 1, likedByMe: true }));
    socialService.listComments.mockResolvedValueOnce({
      items: [],
      nextCursor: null,
      hasNextPage: false,
    });
    socialService.likePost.mockResolvedValueOnce({
      postId: POST_ID,
      liked: true,
      likesCount: 1,
      changed: true,
    });
    socialService.unlikePost.mockResolvedValueOnce({
      postId: POST_ID,
      liked: false,
      likesCount: 0,
      changed: true,
    });

    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/student/community']}>
          <Routes>
            <Route path="/student/community" element={<CommunityFeedPage />} />
            <Route path="/student/posts/:postId" element={<PostDetailPage />} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    const feedBtn = await screen.findByRole('button', { name: /Like\s*0/i });
    await user.click(feedBtn);
    await waitFor(() => expect(feedBtn).toHaveAttribute('aria-pressed', 'true'));

    // Navigate to post detail page, unlike there, and navigate back to feed
    await user.click(screen.getByRole('link', { name: 'Likeable Discussion Post' }));

    const detailBtn = await screen.findByRole('button', { name: /Liked\s*1/i });
    await user.click(detailBtn);

    await waitFor(() => {
      expect(detailBtn).toHaveAttribute('aria-pressed', 'false');
      expect(detailBtn).toHaveTextContent('0');
    });

    // Redux feedsByKey entry was also synchronized immediately
    const generalFeed = store.getState().social.feedsByKey.general;
    expect(generalFeed.items[0]).toMatchObject({ likedByMe: false, likesCount: 0 });
  });

  it('disables liking and unliking on archived subject discussions while displaying existing like count', async () => {
    const store = createStudentStore();
    const archivedPost = makePost({
      scope: 'SUBJECT',
      subjectId: SUBJECT_ID,
      subject: { id: SUBJECT_ID, name: 'Physics 101', isArchived: true },
      likesCount: 7,
      likedByMe: true,
    });

    subjectService.getById.mockResolvedValueOnce({
      id: SUBJECT_ID,
      name: 'Physics 101',
      isArchived: true,
    });
    socialService.listPosts.mockResolvedValueOnce({
      items: [archivedPost],
      nextCursor: null,
      hasNextPage: false,
    });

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

    const likeBtn = await screen.findByRole('button', { name: /Liked\s*7/i });
    expect(likeBtn).toBeDisabled();
    expect(likeBtn).toHaveAttribute('aria-pressed', 'true');
    expect(socialService.likePost).not.toHaveBeenCalled();
    expect(socialService.unlikePost).not.toHaveBeenCalled();
  });
});
