import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { socialService } from './socialService.js';

const STUDENT_1 = '65f1a2b3c4d5e6f7a8b9c0d1';
const STUDENT_2 = '65f1a2b3c4d5e6f7a8b9c0d2';

describe('socialService', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    global.fetch = vi.fn();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('fetches and updates own profile using string IDs', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ id: STUDENT_1, username: 'alice', name: 'Alice', bio: '' }),
    });

    const profile = await socialService.getMyProfile();
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/social/profiles/me'),
      expect.objectContaining({ credentials: 'include' })
    );
    expect(profile.id).toBe(STUDENT_1);

    global.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({ id: STUDENT_1, username: 'alice', name: 'Alice A.', bio: 'Hello!' }),
    });

    const updated = await socialService.updateMyProfile({ name: 'Alice A.', bio: 'Hello!' });
    expect(global.fetch).toHaveBeenLastCalledWith(
      expect.stringContaining('/social/profiles/me'),
      expect.objectContaining({
        method: 'PATCH',
        credentials: 'include',
        body: JSON.stringify({ name: 'Alice A.', bio: 'Hello!' }),
      })
    );
    expect(updated.bio).toBe('Hello!');
  });

  it('searches profiles and paginates followers/following with cursors', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({
          items: [{ id: STUDENT_2, username: 'bob', name: 'Bob', isFollowing: false }],
          nextCursor: 'cursor_1',
          hasNextPage: true,
        }),
    });

    const searchRes = await socialService.searchProfiles({ q: 'bob', limit: 15, cursor: 'abc' });
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/social/profiles/search?q=bob&limit=15&cursor=abc'),
      expect.objectContaining({ credentials: 'include' })
    );
    expect(searchRes.items[0].id).toBe(STUDENT_2);
    expect(searchRes.hasNextPage).toBe(true);
    expect(searchRes.nextCursor).toBe('cursor_1');

    global.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({
          items: [{ id: STUDENT_1, username: 'alice', name: 'Alice', isFollowing: true }],
          nextCursor: null,
          hasNextPage: false,
        }),
    });

    const followers = await socialService.getFollowers(STUDENT_2, { limit: 20 });
    expect(global.fetch).toHaveBeenLastCalledWith(
      expect.stringContaining(`/social/follows/${STUDENT_2}/followers?limit=20`),
      expect.objectContaining({ credentials: 'include' })
    );
    expect(followers.items[0].id).toBe(STUDENT_1);
  });

  it('calls follow and unfollow endpoints and preserves string followingStudentId', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({
          followingStudentId: STUDENT_2,
          following: true,
          followersCount: 3,
          followingCount: 1,
        }),
    });

    const followed = await socialService.followStudent(STUDENT_2);
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining(`/social/follows/${STUDENT_2}`),
      expect.objectContaining({ method: 'POST', credentials: 'include' })
    );
    expect(followed.followingStudentId).toBe(STUDENT_2);
    expect(followed.following).toBe(true);

    global.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({
          followingStudentId: STUDENT_2,
          following: false,
          followersCount: 2,
          followingCount: 1,
        }),
    });

    const unfollowed = await socialService.unfollowStudent(STUDENT_2);
    expect(global.fetch).toHaveBeenLastCalledWith(
      expect.stringContaining(`/social/follows/${STUDENT_2}`),
      expect.objectContaining({ method: 'DELETE', credentials: 'include' })
    );
    expect(unfollowed.following).toBe(false);
  });

  it('creates, lists, fetches, updates, and soft-deletes discussion posts', async () => {
    const POST_UUID = '11111111-1111-4111-8111-111111111111';
    const SUBJECT_ID = '65f1a2b3c4d5e6f7a8b9c0d9';

    global.fetch.mockResolvedValueOnce({
      ok: true,
      status: 201,
      json: () =>
        Promise.resolve({
          id: POST_UUID,
          scope: 'SUBJECT',
          subjectId: SUBJECT_ID,
          title: 'Course Q1',
          body: 'Question body',
        }),
    });
    const created = await socialService.createPost({
      scope: 'SUBJECT',
      subjectId: SUBJECT_ID,
      title: 'Course Q1',
      body: 'Question body',
    });
    expect(created.subjectId).toBe(SUBJECT_ID);
    expect(global.fetch).toHaveBeenLastCalledWith(
      expect.stringContaining('/social/posts'),
      expect.objectContaining({ method: 'POST', credentials: 'include' })
    );

    global.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({
          items: [{ id: POST_UUID, scope: 'SUBJECT', subjectId: SUBJECT_ID, title: 'Course Q1' }],
          nextCursor: 'next-c',
          hasNextPage: true,
        }),
    });
    const list = await socialService.listPosts({ feed: 'subject', subjectId: SUBJECT_ID, limit: 20 });
    expect(list.hasNextPage).toBe(true);
    expect(list.items[0].id).toBe(POST_UUID);

    global.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ id: POST_UUID, title: 'Edited Title', body: 'Edited body' }),
    });
    const updated = await socialService.updatePost(POST_UUID, {
      title: 'Edited Title',
      body: 'Edited body',
    });
    expect(updated.title).toBe('Edited Title');

    global.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ id: POST_UUID, deleted: true }),
    });
    const deleted = await socialService.deletePost(POST_UUID);
    expect(deleted.deleted).toBe(true);
  });

  it('lists comments, creates top-level comments and replies, and updates/deletes comments', async () => {
    const POST_UUID = '11111111-1111-4111-8111-111111111111';
    const COMMENT_UUID = '22222222-2222-4222-8222-222222222222';
    const REPLY_UUID = '33333333-3333-4333-8333-333333333333';

    global.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({
          items: [{ id: COMMENT_UUID, body: 'Top comment', replies: [] }],
          nextCursor: 'comment-cursor-1',
          hasNextPage: true,
        }),
    });
    const commentsPage = await socialService.listComments(POST_UUID, { limit: 20 });
    expect(global.fetch).toHaveBeenLastCalledWith(
      expect.stringContaining(`/social/posts/${POST_UUID}/comments?limit=20`),
      expect.objectContaining({ credentials: 'include' })
    );
    expect(commentsPage.hasNextPage).toBe(true);

    global.fetch.mockResolvedValueOnce({
      ok: true,
      status: 201,
      json: () => Promise.resolve({ id: COMMENT_UUID, postId: POST_UUID, body: 'New comment' }),
    });
    const createdComment = await socialService.createComment(POST_UUID, { body: 'New comment' });
    expect(createdComment.id).toBe(COMMENT_UUID);

    global.fetch.mockResolvedValueOnce({
      ok: true,
      status: 201,
      json: () =>
        Promise.resolve({
          id: REPLY_UUID,
          postId: POST_UUID,
          parentCommentId: COMMENT_UUID,
          body: 'New reply',
        }),
    });
    const createdReply = await socialService.createReply(COMMENT_UUID, { body: 'New reply' });
    expect(global.fetch).toHaveBeenLastCalledWith(
      expect.stringContaining(`/social/comments/${COMMENT_UUID}/replies`),
      expect.objectContaining({ method: 'POST', credentials: 'include' })
    );
    expect(createdReply.parentCommentId).toBe(COMMENT_UUID);

    global.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ id: COMMENT_UUID, body: 'Edited comment' }),
    });
    const edited = await socialService.updateComment(COMMENT_UUID, { body: 'Edited comment' });
    expect(edited.body).toBe('Edited comment');

    global.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ id: COMMENT_UUID, deleted: true }),
    });
    const removed = await socialService.deleteComment(COMMENT_UUID);
    expect(removed.deleted).toBe(true);
  });

  it('calls PUT and DELETE /social/posts/:postId/like for liking and unliking posts', async () => {
    const postUuid = '11111111-1111-4111-8111-111111111111';
    global.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({ postId: postUuid, liked: true, likesCount: 4, changed: true }),
    });

    const likeRes = await socialService.likePost(postUuid);
    expect(global.fetch).toHaveBeenLastCalledWith(
      expect.stringContaining(`/social/posts/${postUuid}/like`),
      expect.objectContaining({ method: 'PUT', credentials: 'include' })
    );
    expect(likeRes).toEqual({ postId: postUuid, liked: true, likesCount: 4, changed: true });

    global.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({ postId: postUuid, liked: false, likesCount: 3, changed: true }),
    });

    const unlikeRes = await socialService.unlikePost(postUuid);
    expect(global.fetch).toHaveBeenLastCalledWith(
      expect.stringContaining(`/social/posts/${postUuid}/like`),
      expect.objectContaining({ method: 'DELETE', credentials: 'include' })
    );
    expect(unlikeRes).toEqual({ postId: postUuid, liked: false, likesCount: 3, changed: true });
  });

  it('serializes feed=following, feed=author, authorId, and keyword search parameters on listPosts', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ items: [], nextCursor: null, hasNextPage: false }),
    });

    await socialService.listPosts({ feed: 'following', q: '  100% SQL  ', limit: 10 });
    expect(global.fetch).toHaveBeenLastCalledWith(
      expect.stringContaining('/social/posts?feed=following&q=100%25+SQL&limit=10'),
      expect.objectContaining({ credentials: 'include' })
    );

    global.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ items: [], nextCursor: null, hasNextPage: false }),
    });

    await socialService.listPosts({
      feed: 'author',
      authorId: STUDENT_2,
      q: '   ',
      limit: 20,
    });
    const lastUrl = global.fetch.mock.calls.at(-1)[0];
    expect(lastUrl).toContain(`/social/posts?feed=author&authorId=${STUDENT_2}&limit=20`);
    expect(lastUrl).not.toContain('q=');
  });

  it('submits content reports with trimmed optional details via POST /social/reports', async () => {
    const POST_UUID = '11111111-1111-4111-8111-111111111111';
    global.fetch.mockResolvedValueOnce({
      ok: true,
      status: 201,
      json: () =>
        Promise.resolve({
          id: '99999999-9999-4999-8999-999999999999',
          targetType: 'POST',
          targetId: POST_UUID,
          reason: 'HARASSMENT',
          status: 'PENDING',
        }),
    });

    const res = await socialService.submitReport({
      targetType: 'POST',
      targetId: POST_UUID,
      reason: 'HARASSMENT',
      details: '  Abusive message  ',
    });

    expect(global.fetch).toHaveBeenLastCalledWith(
      expect.stringContaining('/social/reports'),
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
        body: JSON.stringify({
          targetType: 'POST',
          targetId: POST_UUID,
          reason: 'HARASSMENT',
          details: 'Abusive message',
        }),
      })
    );
    expect(res.status).toBe('PENDING');
  });
});
