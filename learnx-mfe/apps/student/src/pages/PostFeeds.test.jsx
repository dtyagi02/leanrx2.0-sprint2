import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'react-redux';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { createStudentStore } from '../store/store.js';
import {
  createPostThunk,
  deletePostThunk,
  feedKeyFor,
  fetchPostsFeedThunk,
  fetchStudentProfileThunk,
  invalidateFollowingFeeds,
  resetSocialData,
} from '../store/socialSlice.js';
import { CommunityFeedPage } from './CommunityFeedPage.jsx';
import { SubjectDiscussionsPage } from './SubjectDiscussionsPage.jsx';
import { PostDetailPage } from './PostDetailPage.jsx';
import { StudentProfilePage } from './StudentProfilePage.jsx';

vi.mock('@shared/services/socialService.js', () => ({
  socialService: {
    getMyProfile: vi.fn(),
    updateMyProfile: vi.fn(),
    getProfile: vi.fn(),
    searchProfiles: vi.fn(),
    followStudent: vi.fn(),
    unfollowStudent: vi.fn(),
    getFollowers: vi.fn(),
    getFollowing: vi.fn(),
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

const ALICE_ID = '65f1a2b3c4d5e6f7a8b9c0d1';
const BOB_ID = '65f1a2b3c4d5e6f7a8b9c0d2';
const SUBJECT_ID = '65f1a2b3c4d5e6f7a8b9c0a1';
const POST_1 = '11111111-1111-4111-8111-111111111111';
const POST_2 = '22222222-2222-4222-8222-222222222222';
const POST_3 = '33333333-3333-4333-8333-333333333333';

function makePost(overrides = {}) {
  return {
    id: POST_1,
    scope: 'GENERAL',
    subjectId: null,
    subject: null,
    author: { id: ALICE_ID, username: 'alice_dev', name: 'Alice Dev' },
    title: 'General Post',
    body: 'Body content',
    likesCount: 0,
    commentsCount: 0,
    likedByMe: false,
    isAuthor: true,
    createdAt: '2026-12-21T10:00:00.000Z',
    updatedAt: '2026-12-21T10:00:00.000Z',
    ...overrides,
  };
}

describe('Social Phase 6: Community Feeds, Submit-Only Search, Pagination & Profile Posts', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    socialService.searchProfiles.mockResolvedValue({
      items: [],
      nextCursor: null,
      hasNextPage: false,
    });
  });

  it('switches between General and Following tabs, uses submit-only search without typing requests, clears search, and isolates search across tabs', async () => {
    const user = userEvent.setup();
    const store = createStudentStore();

    socialService.listPosts
      .mockResolvedValueOnce({
        items: [makePost({ id: POST_1, title: 'General Thread' })],
        nextCursor: null,
        hasNextPage: false,
      })
      .mockResolvedValueOnce({
        items: [makePost({ id: POST_2, title: 'Matched SQL Thread' })],
        nextCursor: null,
        hasNextPage: false,
      })
      .mockResolvedValueOnce({
        items: [makePost({ id: POST_1, title: 'General Thread' })],
        nextCursor: null,
        hasNextPage: false,
      })
      .mockResolvedValueOnce({
        items: [makePost({ id: POST_3, title: 'Following Thread', author: { id: BOB_ID, username: 'bob', name: 'Bob' }, isAuthor: false })],
        nextCursor: null,
        hasNextPage: false,
      })
      .mockResolvedValueOnce({
        items: [makePost({ id: POST_3, title: 'Following Thread', author: { id: BOB_ID, username: 'bob', name: 'Bob' }, isAuthor: false })],
        nextCursor: null,
        hasNextPage: false,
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

    expect(await screen.findByText('General Thread')).toBeInTheDocument();
    expect(socialService.listPosts).toHaveBeenCalledTimes(1);

    // Typing MUST NOT fire any API calls
    const searchInput = screen.getByLabelText('Search discussions');
    await user.type(searchInput, 'SQL');
    expect(socialService.listPosts).toHaveBeenCalledTimes(1);

    // Clicking Search button submits search on General feed
    await user.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText('Matched SQL Thread')).toBeInTheDocument();
    expect(socialService.listPosts).toHaveBeenCalledTimes(2);
    expect(socialService.listPosts).toHaveBeenLastCalledWith({
      feed: 'general',
      subjectId: undefined,
      q: 'SQL',
      limit: 20,
      cursor: null,
    });

    // Clear restores unfiltered General feed
    await user.click(screen.getByRole('button', { name: 'Clear' }));
    expect(searchInput).toHaveValue('');
    expect(await screen.findByText('General Thread')).toBeInTheDocument();
    expect(socialService.listPosts).toHaveBeenCalledTimes(3);

    // Type again and submit via Enter key
    await user.type(searchInput, 'SQL{enter}');
    await waitFor(() => expect(socialService.listPosts).toHaveBeenCalledTimes(4));
    expect(socialService.listPosts).toHaveBeenLastCalledWith({
      feed: 'general',
      subjectId: undefined,
      q: 'SQL',
      limit: 20,
      cursor: null,
    });

    // Switching to Following tab resets stale search and loads unfiltered Following feed
    await user.click(screen.getByRole('tab', { name: 'Following' }));
    expect(searchInput).toHaveValue('');
    expect(await screen.findByText('Following Thread')).toBeInTheDocument();
    expect(socialService.listPosts).toHaveBeenLastCalledWith({
      feed: 'following',
      subjectId: undefined,
      limit: 20,
      cursor: null,
    });
  });

  it('prevents duplicate posts on append pagination, handles append errors cleanly, and supports retry without losing loaded items', async () => {
    const user = userEvent.setup();
    const store = createStudentStore();

    socialService.listPosts
      .mockResolvedValueOnce({
        items: [makePost({ id: POST_1, title: 'First Item' })],
        nextCursor: 'cur-1',
        hasNextPage: true,
      })
      .mockRejectedValueOnce(new Error('Temporary timeout'))
      .mockResolvedValueOnce({
        items: [
          makePost({ id: POST_1, title: 'First Item' }),
          makePost({ id: POST_2, title: 'Second Item' }),
        ],
        nextCursor: null,
        hasNextPage: false,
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

    expect(await screen.findByText('First Item')).toBeInTheDocument();

    // First Load more fails -> existing items remain and error renders inline
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Temporary timeout');
    expect(screen.getByText('First Item')).toBeInTheDocument();

    // Retry Load more succeeds and deduplicates POST_1
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Second Item')).toBeInTheDocument();
    expect(screen.getAllByText('First Item')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('displays own posts + Find Students on own profile, and peer posts without Find Students on peer profile', async () => {
    const store = createStudentStore();

    socialService.getMyProfile.mockResolvedValueOnce({
      id: ALICE_ID,
      username: 'alice_dev',
      name: 'Alice Dev',
      bio: '',
      role: 'STUDENT',
      followersCount: 1,
      followingCount: 1,
      postsCount: 1,
      isOwnProfile: true,
      isFollowing: false,
      createdAt: '2026-12-20T10:00:00.000Z',
    });
    socialService.getProfile.mockResolvedValueOnce({
      id: BOB_ID,
      username: 'bob_sql',
      name: 'Bob SQL',
      bio: '',
      role: 'STUDENT',
      followersCount: 3,
      followingCount: 2,
      postsCount: 1,
      isOwnProfile: false,
      isFollowing: true,
      createdAt: '2026-12-20T10:00:00.000Z',
    });
    socialService.listPosts
      .mockResolvedValueOnce({
        items: [makePost({ id: POST_1, title: 'Alice Own Profile Post' })],
        nextCursor: null,
        hasNextPage: false,
      })
      .mockResolvedValueOnce({
        items: [
          makePost({
            id: POST_2,
            title: 'Bob Peer Profile Post',
            author: { id: BOB_ID, username: 'bob_sql', name: 'Bob SQL' },
            isAuthor: false,
          }),
        ],
        nextCursor: null,
        hasNextPage: false,
      });

    // Own profile
    const { unmount } = render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/student/profile']}>
          <Routes>
            <Route path="/student/profile" element={<StudentProfilePage />} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    expect(await screen.findByText('Alice Own Profile Post')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Your Posts' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Find Students' })).toBeInTheDocument();
    expect(socialService.listPosts).toHaveBeenCalledWith({
      feed: 'author',
      authorId: ALICE_ID,
      limit: 20,
      cursor: null,
    });

    unmount();

    // Peer profile
    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={[`/student/profile/${BOB_ID}`]}>
          <Routes>
            <Route path="/student/profile/:studentId" element={<StudentProfilePage />} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    expect(await screen.findByText('Bob Peer Profile Post')).toBeInTheDocument();
    expect(screen.queryByText('Alice Own Profile Post')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Find Students' })).not.toBeInTheDocument();
    expect(socialService.listPosts).toHaveBeenLastCalledWith({
      feed: 'author',
      authorId: BOB_ID,
      limit: 20,
      cursor: null,
    });
  });

  it('synchronizes cached profile postsCount on create and delete across Community, Subject Discussions, and Post Detail routes, invalidates following caches, and isolates sessions via resetSocialData', async () => {
    const user = userEvent.setup();
    const store = createStudentStore();

    socialService.getMyProfile.mockResolvedValue({
      id: ALICE_ID,
      username: 'alice_dev',
      name: 'Alice Dev',
      bio: '',
      role: 'STUDENT',
      followersCount: 1,
      followingCount: 1,
      postsCount: 2,
      isOwnProfile: true,
      isFollowing: false,
      createdAt: '2026-12-20T10:00:00.000Z',
    });
    await store.dispatch(fetchStudentProfileThunk(null));
    expect(store.getState().social.profilesByKey.me.data.postsCount).toBe(2);

    // 1. Create post increments cached postsCount (2 -> 3) & marks search cache stale instead of polluting it
    socialService.listPosts.mockResolvedValue({
      items: [makePost({ id: POST_1, title: 'Search Result' })],
      nextCursor: null,
      hasNextPage: false,
    });
    await store.dispatch(fetchPostsFeedThunk({ feed: 'general', q: 'Search' }));

    socialService.createPost.mockResolvedValueOnce(
      makePost({ id: POST_2, title: 'Unrelated New Post' })
    );
    await store.dispatch(
      createPostThunk({ scope: 'GENERAL', subjectId: null, title: 'Unrelated New Post', body: 'Body' })
    );
    expect(store.getState().social.profilesByKey.me.data.postsCount).toBe(3);
    const searchCache = store.getState().social.feedsByKey[feedKeyFor({ feed: 'general', q: 'Search' })];
    expect(searchCache.items.map((p) => p.id)).toEqual([POST_1]);
    expect(searchCache.needsRefresh).toBe(true);

    // 2. Delete from CommunityFeedPage decrements cached postsCount (3 -> 2)
    socialService.listPosts.mockResolvedValueOnce({
      items: [makePost({ id: POST_2, title: 'Community Delete Target' })],
      nextCursor: null,
      hasNextPage: false,
    });
    socialService.deletePost.mockImplementation(async (id) => ({ id, deleted: true }));

    const r1 = render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/student/community']}>
          <Routes>
            <Route path="/student/community" element={<CommunityFeedPage />} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );
    expect(await screen.findByText('Community Delete Target')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Confirm Delete' }));
    await waitFor(() => expect(store.getState().social.profilesByKey.me.data.postsCount).toBe(2));
    r1.unmount();

    // 3. Delete from SubjectDiscussionsPage decrements cached postsCount (2 -> 1)
    subjectService.getById.mockResolvedValueOnce({
      id: SUBJECT_ID,
      name: 'Algorithms',
      isArchived: false,
    });
    socialService.listPosts.mockResolvedValueOnce({
      items: [
        makePost({
          id: POST_3,
          scope: 'SUBJECT',
          subjectId: SUBJECT_ID,
          subject: { id: SUBJECT_ID, name: 'Algorithms', isArchived: false },
          title: 'Subject Delete Target',
        }),
      ],
      nextCursor: null,
      hasNextPage: false,
    });

    const r2 = render(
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
    expect(await screen.findByText('Subject Delete Target')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Confirm Delete' }));
    await waitFor(() => expect(store.getState().social.profilesByKey.me.data.postsCount).toBe(1));
    r2.unmount();

    // 4. Delete from PostDetailPage decrements cached postsCount (1 -> 0)
    socialService.getPost.mockResolvedValueOnce(makePost({ id: POST_1, title: 'Detail Delete Target' }));
    socialService.listComments.mockResolvedValueOnce({
      items: [],
      nextCursor: null,
      hasNextPage: false,
    });
    socialService.listPosts.mockResolvedValueOnce({ items: [], nextCursor: null, hasNextPage: false });

    const r3 = render(
      <Provider store={store}>
        <MemoryRouter initialEntries={[`/student/posts/${POST_1}`]}>
          <Routes>
            <Route path="/student/posts/:postId" element={<PostDetailPage />} />
            <Route path="/student/community" element={<CommunityFeedPage />} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Detail Delete Target' })
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Confirm Delete' }));
    await waitFor(() => expect(store.getState().social.profilesByKey.me.data.postsCount).toBe(0));
    r3.unmount();

    // 5. Following feed invalidation + session reset clears all social caches cleanly
    socialService.listPosts.mockResolvedValueOnce({ items: [], nextCursor: null, hasNextPage: false });
    await store.dispatch(fetchPostsFeedThunk({ feed: 'following' }));
    store.dispatch(invalidateFollowingFeeds());
    expect(store.getState().social.feedsByKey.following.needsRefresh).toBe(true);

    // Direct deletePostThunk fallback when post is not in memory still marks profile stale
    await store.dispatch(deletePostThunk('99999999-9999-4999-8999-999999999999'));
    expect(store.getState().social.profilesByKey.me.needsRefresh).toBe(true);

    store.dispatch(resetSocialData());
    expect(store.getState().social).toEqual({
      feedsByKey: {},
      profilesByKey: {},
      commentsByPostId: {},
      commentSnapshots: {},
      likePendingByPostId: {},
      likeSnapshots: {},
      activePost: null,
      activePostLoading: false,
      activePostError: null,
    });
  });
});
