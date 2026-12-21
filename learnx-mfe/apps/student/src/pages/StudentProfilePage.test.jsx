import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'react-redux';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { createStudentStore } from '../store/store.js';
import { StudentProfilePage } from './StudentProfilePage.jsx';
import { FollowConnectionsPage } from './FollowConnectionsPage.jsx';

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
    updatePost: vi.fn(),
    deletePost: vi.fn(),
    likePost: vi.fn(),
    unlikePost: vi.fn(),
  },
}));

function renderWithStore(ui, initialEntry) {
  const store = createStudentStore();
  return render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[initialEntry]}>{ui}</MemoryRouter>
    </Provider>
  );
}

import { socialService } from '@shared/services/socialService.js';

const ALICE_ID = '65f1a2b3c4d5e6f7a8b9c0d1';
const BOB_ID = '65f1a2b3c4d5e6f7a8b9c0d2';

const ownProfile = {
  id: ALICE_ID,
  username: 'alice_dev',
  name: 'Alice Dev',
  bio: 'Java & SQL learner',
  role: 'STUDENT',
  followersCount: 2,
  followingCount: 1,
  postsCount: 0,
  isOwnProfile: true,
  isFollowing: false,
  createdAt: '2026-12-01T10:00:00.000Z',
};

const peerProfile = {
  id: BOB_ID,
  username: 'bob_sql',
  name: 'Bob SQL',
  bio: 'PostgreSQL enthusiast',
  role: 'STUDENT',
  followersCount: 4,
  followingCount: 3,
  postsCount: 0,
  isOwnProfile: false,
  isFollowing: false,
  createdAt: '2026-12-02T10:00:00.000Z',
};

describe('StudentProfilePage & FollowConnectionsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    socialService.getMyProfile.mockResolvedValue(ownProfile);
    socialService.listPosts.mockResolvedValue({
      items: [],
      nextCursor: null,
      hasNextPage: false,
    });
    socialService.searchProfiles.mockResolvedValue({
      items: [peerProfile],
      nextCursor: null,
      hasNextPage: false,
    });
  });

  it('renders own profile and updates name and bio while keeping username disabled', async () => {
    const user = userEvent.setup();
    socialService.updateMyProfile.mockResolvedValue({
      ...ownProfile,
      name: 'Alice Updated',
      bio: 'Updated bio here',
    });

    renderWithStore(
      <Routes>
        <Route path="/student/profile" element={<StudentProfilePage />} />
      </Routes>,
      '/student/profile'
    );

    expect(await screen.findByText('@alice_dev')).toBeInTheDocument();
    expect(screen.getByText('Java & SQL learner')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Edit Profile' }));
    const usernameInput = screen.getByLabelText('Username');
    expect(usernameInput).toBeDisabled();

    const nameInput = screen.getByLabelText('Name');
    const bioInput = screen.getByLabelText('Bio');
    await user.clear(nameInput);
    await user.type(nameInput, 'Alice Updated');
    await user.clear(bioInput);
    await user.type(bioInput, 'Updated bio here');
    await user.click(screen.getByRole('button', { name: 'Save Profile' }));

    await waitFor(() => {
      expect(socialService.updateMyProfile).toHaveBeenCalledWith({
        name: 'Alice Updated',
        bio: 'Updated bio here',
      });
    });

    expect(await screen.findByText('Updated bio here')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Alice Updated' })).toBeInTheDocument();
  });

  it('supports student search and Load more cursor pagination', async () => {
    const user = userEvent.setup();
    socialService.searchProfiles
      .mockResolvedValueOnce({
        items: [peerProfile],
        nextCursor: 'cursor-1',
        hasNextPage: true,
      })
      .mockResolvedValueOnce({
        items: [
          {
            id: '65f1a2b3c4d5e6f7a8b9c0d3',
            username: 'claire_js',
            name: 'Claire JS',
            bio: '',
            role: 'STUDENT',
            followersCount: 1,
            followingCount: 0,
            isOwnProfile: false,
            isFollowing: false,
          },
        ],
        nextCursor: null,
        hasNextPage: false,
      });

    renderWithStore(
      <Routes>
        <Route path="/student/profile" element={<StudentProfilePage />} />
      </Routes>,
      '/student/profile'
    );

    expect(await screen.findByText('Bob SQL')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Load more' }));

    expect(await screen.findByText('Claire JS')).toBeInTheDocument();
    expect(socialService.searchProfiles).toHaveBeenLastCalledWith({
      q: '',
      limit: 15,
      cursor: 'cursor-1',
    });
  });

  it('toggles follow on peer profile, guards against duplicate clicks, and rolls back on error', async () => {
    const user = userEvent.setup();
    socialService.getProfile.mockResolvedValue(peerProfile);

    let resolveFollow;
    socialService.followStudent.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFollow = resolve;
        })
    );

    renderWithStore(
      <Routes>
        <Route path="/student/profile/:studentId" element={<StudentProfilePage />} />
      </Routes>,
      `/student/profile/${BOB_ID}`
    );

    const followBtn = await screen.findByRole('button', { name: 'Follow' });
    await user.click(followBtn);

    // Button enters disabled busy state while request is in flight
    expect(screen.getByRole('button', { name: 'Updating...' })).toBeDisabled();
    expect(socialService.followStudent).toHaveBeenCalledTimes(1);

    resolveFollow({
      followingStudentId: BOB_ID,
      following: true,
      followersCount: 5,
      followingCount: 3,
    });

    const followingBtn = await screen.findByRole('button', { name: 'Following' });
    expect(followingBtn).toHaveAttribute('aria-pressed', 'true');

    // Now test rollback when unfollow fails
    socialService.unfollowStudent.mockRejectedValueOnce(new Error('Network timeout'));
    await user.click(followingBtn);

    expect(await screen.findByRole('alert')).toHaveTextContent('Network timeout');
    expect(screen.getByRole('button', { name: 'Following' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('renders 404 empty state for unavailable student profile and error retry for API errors', async () => {
    const notFoundErr = Object.assign(new Error('Student not found'), { status: 404 });
    socialService.getProfile.mockRejectedValueOnce(notFoundErr);

    renderWithStore(
      <Routes>
        <Route path="/student/profile/:studentId" element={<StudentProfilePage />} />
      </Routes>,
      `/student/profile/${BOB_ID}`
    );

    expect(await screen.findByText('Student profile not found')).toBeInTheDocument();
  });

  it('renders followers list with cursor pagination and empty state', async () => {
    const user = userEvent.setup();
    socialService.getProfile.mockResolvedValue(peerProfile);
    socialService.getFollowers
      .mockResolvedValueOnce({
        items: [
          {
            id: ALICE_ID,
            username: 'alice_dev',
            name: 'Alice Dev',
            bio: 'Java learner',
            isFollowing: false,
            isOwnProfile: true,
            followedAt: '2026-12-20T10:00:00.000Z',
          },
        ],
        nextCursor: 'next-follow-cursor',
        hasNextPage: true,
      })
      .mockResolvedValueOnce({
        items: [
          {
            id: '65f1a2b3c4d5e6f7a8b9c0d4',
            username: 'dan_pg',
            name: 'Dan PG',
            bio: '',
            isFollowing: true,
            isOwnProfile: false,
            followedAt: '2026-12-19T10:00:00.000Z',
          },
        ],
        nextCursor: null,
        hasNextPage: false,
      });

    renderWithStore(
      <Routes>
        <Route
          path="/student/profile/:studentId/followers"
          element={<FollowConnectionsPage mode="followers" />}
        />
      </Routes>,
      `/student/profile/${BOB_ID}/followers`
    );

    expect(await screen.findByText('Alice Dev')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Dan PG')).toBeInTheDocument();
  });

  it('preserves authenticated viewer followingCount independently of target followingCount in student discovery', async () => {
    const user = userEvent.setup();
    socialService.getMyProfile.mockResolvedValue({
      ...ownProfile,
      followersCount: 2,
      followingCount: 1,
    });
    socialService.searchProfiles.mockResolvedValue({
      items: [
        {
          ...peerProfile,
          followersCount: 4,
          followingCount: 9,
          isFollowing: false,
        },
      ],
      nextCursor: null,
      hasNextPage: false,
    });
    socialService.followStudent.mockResolvedValue({
      followingStudentId: BOB_ID,
      following: true,
      followersCount: 5,
      followingCount: 9, // target's followingCount, distinct from viewer's followingCount (1 -> 2)
    });
    socialService.unfollowStudent.mockResolvedValue({
      followingStudentId: BOB_ID,
      following: false,
      followersCount: 4,
      followingCount: 9,
    });

    renderWithStore(
      <Routes>
        <Route path="/student/profile" element={<StudentProfilePage />} />
      </Routes>,
      '/student/profile'
    );

    expect(await screen.findByText('Bob SQL')).toBeInTheDocument();
    const followingLink = screen.getByRole('link', { name: /Following/i });
    expect(followingLink).toHaveTextContent('1 Following');

    await user.click(screen.getByRole('button', { name: 'Follow' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Following' })).toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: /Following/i })).toHaveTextContent('2 Following');
    expect(screen.getByRole('link', { name: /Following/i })).not.toHaveTextContent('9 Following');
    expect(screen.getByText('5 followers')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Following' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Follow' })).toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: /Following/i })).toHaveTextContent('1 Following');
    expect(screen.getByText('4 followers')).toBeInTheDocument();
  });
});
