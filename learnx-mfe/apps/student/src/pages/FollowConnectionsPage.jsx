import { useCallback, useEffect, useState } from 'react';
import { useDispatch } from 'react-redux';
import { Link, useParams } from 'react-router-dom';
import { ApiErrorState } from '@shared/components/ApiErrorState.jsx';
import { Card } from '@shared/components/Card.jsx';
import { EmptyState } from '@shared/components/EmptyState.jsx';
import { PageSection } from '@shared/components/PageHeader.jsx';
import { Skeleton } from '@shared/components/Skeleton.jsx';
import { socialService } from '@shared/services/socialService.js';
import { FollowButton } from '../components/social/FollowButton.jsx';
import {
  adjustOwnProfileFollowingCount,
  invalidateFollowingFeeds,
} from '../store/socialSlice.js';

export function FollowConnectionsPage({ mode = 'followers' }) {
  const { studentId } = useParams();
  const dispatch = useDispatch();
  const [profile, setProfile] = useState(null);
  const [items, setItems] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState('');

  const fetchConnections = useCallback(
    async ({ cursor = null, append = false } = {}) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
        setError(null);
      }
      setActionError('');

      try {
        const loader =
          mode === 'following' ? socialService.getFollowing : socialService.getFollowers;
        if (append) {
          const page = await loader(studentId, { limit: 20, cursor });
          setItems((prev) => [...prev, ...page.items]);
          setNextCursor(page.nextCursor);
          setHasNextPage(page.hasNextPage);
        } else {
          const [profileData, page] = await Promise.all([
            socialService.getProfile(studentId),
            loader(studentId, { limit: 20 }),
          ]);
          setProfile(profileData);
          setItems(page.items);
          setNextCursor(page.nextCursor);
          setHasNextPage(page.hasNextPage);
        }
      } catch (err) {
        if (append) {
          setActionError(err.message || 'Unable to load more connections');
        } else {
          setError(err);
        }
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [studentId, mode]
  );

  useEffect(() => {
    fetchConnections();
  }, [fetchConnections]);

  async function handleFollowToggle({ studentId: targetId, nextFollowing }) {
    const previousItems = items;
    setActionError('');
    setItems((prev) =>
      prev.map((item) =>
        item.id === targetId ? { ...item, isFollowing: nextFollowing } : item
      )
    );
    try {
      const targetItem = previousItems.find((item) => item.id === targetId);
      const viewerDelta =
        Boolean(targetItem?.isFollowing) === Boolean(nextFollowing) ? 0 : nextFollowing ? 1 : -1;
      const res = nextFollowing
        ? await socialService.followStudent(targetId)
        : await socialService.unfollowStudent(targetId);
      setItems((prev) =>
        prev.map((item) =>
          item.id === targetId ? { ...item, isFollowing: res.following } : item
        )
      );
      if (viewerDelta !== 0) {
        dispatch(adjustOwnProfileFollowingCount(viewerDelta));
      }
      dispatch(invalidateFollowingFeeds());
    } catch (err) {
      setItems(previousItems);
      setActionError(err.message || 'Unable to update follow status');
    }
  }

  const headingTitle =
    mode === 'following'
      ? `${profile?.name || 'Student'} — Following`
      : `${profile?.name || 'Student'} — Followers`;

  if (loading) {
    return (
      <PageSection eyebrow="Connections" title="Loading connections...">
        <Skeleton count={4} height={68} />
      </PageSection>
    );
  }

  if (error) {
    if (error.status === 404) {
      return (
        <PageSection eyebrow="Connections" title="Student not found">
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
    return <ApiErrorState onRetry={() => fetchConnections()} />;
  }

  return (
    <PageSection
      eyebrow="Connections"
      title={headingTitle}
      actions={
        <Link className="button secondary" to={`/student/profile/${studentId}`}>
          Back to Profile
        </Link>
      }
    >
      <div className="tabs">
        <Link
          className={`tab ${mode === 'followers' ? 'active' : ''}`}
          to={`/student/profile/${studentId}/followers`}
        >
          Followers ({profile?.followersCount ?? 0})
        </Link>
        <Link
          className={`tab ${mode === 'following' ? 'active' : ''}`}
          to={`/student/profile/${studentId}/following`}
        >
          Following ({profile?.followingCount ?? 0})
        </Link>
      </div>

      {actionError && (
        <p className="error-text" role="alert">
          {actionError}
        </p>
      )}

      {items.length === 0 ? (
        <EmptyState
          title={mode === 'following' ? 'Not following anyone yet' : 'No followers yet'}
        >
          {mode === 'following'
            ? 'Students this learner follows will appear here.'
            : 'Students following this learner will appear here.'}
        </EmptyState>
      ) : (
        <Card className="stack">
          <div className="list">
            {items.map((person) => (
              <div className="row" key={person.id}>
                <div>
                  <Link
                    to={`/student/profile/${person.id}`}
                    style={{ fontWeight: 700, textDecoration: 'none', color: 'inherit' }}
                  >
                    {person.name || person.username}
                  </Link>
                  <div className="muted">@{person.username}</div>
                  {person.bio && <div style={{ marginTop: 4 }}>{person.bio}</div>}
                </div>
                <FollowButton
                  studentId={person.id}
                  isFollowing={person.isFollowing}
                  isOwnProfile={person.isOwnProfile}
                  onToggle={handleFollowToggle}
                />
              </div>
            ))}
          </div>

          {hasNextPage && (
            <div>
              <button
                type="button"
                className="button secondary"
                disabled={loadingMore}
                onClick={() => fetchConnections({ cursor: nextCursor, append: true })}
              >
                {loadingMore ? 'Loading...' : 'Load more'}
              </button>
            </div>
          )}
        </Card>
      )}
    </PageSection>
  );
}
