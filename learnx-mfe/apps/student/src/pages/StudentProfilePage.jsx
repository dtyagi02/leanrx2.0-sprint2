import { useCallback, useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link, useParams } from 'react-router-dom';
import { ApiErrorState } from '@shared/components/ApiErrorState.jsx';
import { Card } from '@shared/components/Card.jsx';
import { EmptyState } from '@shared/components/EmptyState.jsx';
import { PageSection } from '@shared/components/PageHeader.jsx';
import { Skeleton } from '@shared/components/Skeleton.jsx';
import { socialService } from '@shared/services/socialService.js';
import { FeedPagination } from '../components/social/FeedPagination.jsx';
import { FollowButton } from '../components/social/FollowButton.jsx';
import { PostCard } from '../components/social/PostCard.jsx';
import { StudentProfileHeader } from '../components/social/StudentProfileHeader.jsx';
import {
  adjustOwnProfileFollowingCount,
  deletePostThunk,
  feedKeyFor,
  fetchPostsFeedThunk,
  fetchStudentProfileThunk,
  invalidateFollowingFeeds,
  profileKeyFor,
  setCachedProfile,
  togglePostLikeThunk,
  updatePostThunk,
} from '../store/socialSlice.js';

export function StudentProfilePage() {
  const { studentId } = useParams();
  const dispatch = useDispatch();

  const currentProfileKey = profileKeyFor(studentId || null);
  const profileEntry = useSelector((state) => state.social?.profilesByKey?.[currentProfileKey]);
  const profile = profileEntry?.data ?? null;
  const loading = profileEntry ? Boolean(profileEntry.loading) : true;
  const error = profileEntry?.error ?? null;

  const authorFeedKey = profile?.id
    ? feedKeyFor({ feed: 'author', authorId: profile.id })
    : null;
  const authorFeedState = useSelector((state) =>
    authorFeedKey ? state.social?.feedsByKey?.[authorFeedKey] : null
  );
  const likePendingByPostId = useSelector((state) => state.social?.likePendingByPostId || {});

  const [followError, setFollowError] = useState('');
  const [queryInput, setQueryInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searchCursor, setSearchCursor] = useState(null);
  const [searchHasNextPage, setSearchHasNextPage] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchLoadingMore, setSearchLoadingMore] = useState(false);
  const [searchError, setSearchError] = useState('');

  const loadProfile = useCallback(() => {
    setFollowError('');
    dispatch(fetchStudentProfileThunk(studentId || null));
  }, [dispatch, studentId]);

  const loadAuthorPosts = useCallback(() => {
    if (!profile?.id) return;
    dispatch(
      fetchPostsFeedThunk({
        feed: 'author',
        authorId: profile.id,
        limit: 20,
      })
    );
  }, [dispatch, profile?.id]);

  const runSearch = useCallback(async ({ q, cursor = null, append = false }) => {
    if (append) {
      setSearchLoadingMore(true);
    } else {
      setSearchLoading(true);
    }
    setSearchError('');
    try {
      const data = await socialService.searchProfiles({ q, limit: 15, cursor });
      setSearchResults((prev) => (append ? [...prev, ...data.items] : data.items));
      setSearchCursor(data.nextCursor);
      setSearchHasNextPage(data.hasNextPage);
      setActiveQuery(q);
    } catch (err) {
      setSearchError(err.message || 'Unable to search students');
    } finally {
      setSearchLoading(false);
      setSearchLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  useEffect(() => {
    if (profile?.id && (!authorFeedState || authorFeedState.needsRefresh)) {
      loadAuthorPosts();
    }
  }, [profile?.id, authorFeedState, loadAuthorPosts]);

  useEffect(() => {
    if (!studentId) {
      runSearch({ q: '', cursor: null, append: false });
    }
  }, [studentId, runSearch]);

  async function handleProfileFollowToggle({ studentId: targetId, nextFollowing }) {
    if (!profile) return;
    const snapshot = profile;
    const viewerDelta = Boolean(profile.isFollowing) === Boolean(nextFollowing) ? 0 : nextFollowing ? 1 : -1;
    setFollowError('');
    dispatch(
      setCachedProfile({
        key: currentProfileKey,
        profile: {
          ...profile,
          isFollowing: nextFollowing,
          followersCount: Math.max(0, (profile.followersCount ?? 0) + (nextFollowing ? 1 : -1)),
        },
      })
    );
    try {
      const res = nextFollowing
        ? await socialService.followStudent(targetId)
        : await socialService.unfollowStudent(targetId);
      dispatch(
        setCachedProfile({
          key: currentProfileKey,
          profile: {
            ...snapshot,
            isFollowing: res.following,
            followersCount: res.followersCount,
            followingCount: res.followingCount,
          },
        })
      );
      if (viewerDelta !== 0) {
        dispatch(adjustOwnProfileFollowingCount(viewerDelta));
      }
      dispatch(invalidateFollowingFeeds());
    } catch (err) {
      dispatch(setCachedProfile({ key: currentProfileKey, profile: snapshot }));
      setFollowError(err.message || 'Unable to update follow status');
    }
  }

  async function handleSearchFollowToggle({ studentId: targetId, nextFollowing }) {
    const previousItems = searchResults;
    const targetItem = previousItems.find((item) => item.id === targetId);
    const wasFollowing = Boolean(targetItem?.isFollowing);
    const viewerDelta = wasFollowing === nextFollowing ? 0 : nextFollowing ? 1 : -1;

    setSearchError('');
    setSearchResults((prev) =>
      prev.map((item) =>
        item.id === targetId
          ? {
              ...item,
              isFollowing: nextFollowing,
              followersCount: Math.max(0, (item.followersCount ?? 0) + viewerDelta),
            }
          : item
      )
    );
    if (viewerDelta !== 0) {
      dispatch(adjustOwnProfileFollowingCount(viewerDelta));
    }

    try {
      const res = nextFollowing
        ? await socialService.followStudent(targetId)
        : await socialService.unfollowStudent(targetId);
      setSearchResults((prev) =>
        prev.map((item) =>
          item.id === targetId
            ? {
                ...item,
                isFollowing: res.following,
                followersCount: res.followersCount,
                followingCount: res.followingCount,
              }
            : item
        )
      );
      // Reconcile only the authenticated viewer's followingCount delta without ever
      // overwriting it with res.followingCount (which belongs to the target student).
      if (res.following !== nextFollowing && viewerDelta !== 0) {
        dispatch(adjustOwnProfileFollowingCount(-viewerDelta));
      }
      dispatch(invalidateFollowingFeeds());
    } catch (err) {
      setSearchResults(previousItems);
      if (viewerDelta !== 0) {
        dispatch(adjustOwnProfileFollowingCount(-viewerDelta));
      }
      setSearchError(err.message || 'Unable to update follow status');
    }
  }

  function handleSearchSubmit(event) {
    event.preventDefault();
    runSearch({ q: queryInput.trim(), cursor: null, append: false });
  }

  async function handleEditPost(postId, { title, body }) {
    await dispatch(updatePostThunk({ postId, title, body })).unwrap();
  }

  async function handleDeletePost(postId) {
    await dispatch(deletePostThunk(postId)).unwrap();
  }

  async function handleToggleLike(post) {
    await dispatch(
      togglePostLikeThunk({ postId: post.id, nextLiked: !post.likedByMe })
    ).unwrap();
  }

  if (loading && !profile) {
    return (
      <PageSection eyebrow="Social profile" title="Student Profile">
        <Skeleton count={3} height={80} />
      </PageSection>
    );
  }

  if (error) {
    if (error.status === 404) {
      return (
        <PageSection eyebrow="Social profile" title="Student Profile">
          <EmptyState
            title="Student profile not found"
            action={
              <Link className="button" to="/student/profile">
                Back to My Profile
              </Link>
            }
          >
            This student profile does not exist or is unavailable.
          </EmptyState>
        </PageSection>
      );
    }
    return <ApiErrorState onRetry={loadProfile} />;
  }

  if (!profile) {
    return null;
  }

  const authorItems = authorFeedState?.items || [];
  const authorLoading = authorFeedState ? Boolean(authorFeedState.loading) : true;
  const authorLoadingMore = Boolean(authorFeedState?.loadingMore);
  const authorError = authorFeedState?.error || null;
  const authorAppendError = authorFeedState?.appendError || null;
  const authorHasNextPage = Boolean(authorFeedState?.hasNextPage);
  const authorNextCursor = authorFeedState?.nextCursor ?? null;

  return (
    <PageSection
      eyebrow={profile.isOwnProfile ? 'Your profile' : 'Student profile'}
      title={profile.name || profile.username}
      actions={
        !profile.isOwnProfile ? (
          <Link className="button secondary" to="/student/profile">
            My Profile
          </Link>
        ) : null
      }
    >
      <div className="stack">
        <StudentProfileHeader
          profile={profile}
          onProfileUpdated={(updated) =>
            dispatch(setCachedProfile({ key: currentProfileKey, profile: updated }))
          }
          onFollowToggle={handleProfileFollowToggle}
          followError={followError}
        />

        <section aria-label="Profile posts" className="stack">
          <h2 style={{ margin: 0 }}>{profile.isOwnProfile ? 'Your Posts' : 'Posts'}</h2>
          {authorLoading && authorItems.length === 0 ? (
            <Skeleton count={2} height={100} />
          ) : authorError ? (
            <ApiErrorState onRetry={loadAuthorPosts} />
          ) : authorItems.length === 0 ? (
            <EmptyState title="No posts yet">
              {profile.isOwnProfile
                ? 'Posts you publish in Community and your enrolled courses will appear here.'
                : 'No visible posts from this student yet.'}
            </EmptyState>
          ) : (
            <div className="stack">
              {authorItems.map((post) => (
                <PostCard
                  key={post.id}
                  post={post}
                  onEdit={handleEditPost}
                  onDelete={handleDeletePost}
                  onToggleLike={handleToggleLike}
                  likePending={Boolean(likePendingByPostId[post.id])}
                />
              ))}

              <FeedPagination
                hasNextPage={authorHasNextPage}
                loadingMore={authorLoadingMore}
                error={authorAppendError}
                onLoadMore={() =>
                  dispatch(
                    fetchPostsFeedThunk({
                      feed: 'author',
                      authorId: profile.id,
                      limit: 20,
                      cursor: authorNextCursor,
                      append: true,
                    })
                  )
                }
              />
            </div>
          )}
        </section>

        {profile.isOwnProfile && (
          <Card className="stack">
            <div>
              <h2 style={{ margin: '0 0 6px' }}>Find Students</h2>
              <p className="muted" style={{ margin: 0 }}>
                Discover active learners by name or username.
              </p>
            </div>

            <form className="toolbar" onSubmit={handleSearchSubmit} style={{ marginBottom: 0 }}>
              <input
                aria-label="Search students"
                type="search"
                placeholder="Search by name or username..."
                value={queryInput}
                onChange={(e) => setQueryInput(e.target.value)}
                style={{
                  flex: '1 1 240px',
                  padding: '10px',
                  border: '1px solid #bfc7d8',
                  borderRadius: '7px',
                }}
              />
              <button type="submit" className="button" disabled={searchLoading}>
                {searchLoading ? 'Searching...' : 'Search'}
              </button>
            </form>

            {searchError && (
              <p className="error-text" role="alert" style={{ margin: 0 }}>
                {searchError}
              </p>
            )}

            {searchLoading && searchResults.length === 0 ? (
              <Skeleton count={3} height={58} />
            ) : searchResults.length === 0 ? (
              <EmptyState title="No students found">
                Try another name or username search query.
              </EmptyState>
            ) : (
              <div className="list">
                {searchResults.map((student) => (
                  <div className="row" key={student.id}>
                    <div>
                      <Link
                        to={`/student/profile/${student.id}`}
                        style={{ fontWeight: 700, textDecoration: 'none', color: 'inherit' }}
                      >
                        {student.name || student.username}
                      </Link>
                      <div className="muted">@{student.username}</div>
                      {student.bio && <div style={{ marginTop: 4 }}>{student.bio}</div>}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <span className="muted">{student.followersCount ?? 0} followers</span>
                      <FollowButton
                        studentId={student.id}
                        isFollowing={student.isFollowing}
                        isOwnProfile={student.isOwnProfile}
                        onToggle={handleSearchFollowToggle}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}

            <FeedPagination
              hasNextPage={searchHasNextPage}
              loadingMore={searchLoadingMore}
              onLoadMore={() =>
                runSearch({ q: activeQuery, cursor: searchCursor, append: true })
              }
            />
          </Card>
        )}
      </div>
    </PageSection>
  );
}
