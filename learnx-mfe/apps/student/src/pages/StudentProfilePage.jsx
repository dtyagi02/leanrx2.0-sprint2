import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ApiErrorState } from '@shared/components/ApiErrorState.jsx';
import { Card } from '@shared/components/Card.jsx';
import { EmptyState } from '@shared/components/EmptyState.jsx';
import { PageSection } from '@shared/components/PageHeader.jsx';
import { Skeleton } from '@shared/components/Skeleton.jsx';
import { socialService } from '@shared/services/socialService.js';
import { FollowButton } from '../components/social/FollowButton.jsx';
import { StudentProfileHeader } from '../components/social/StudentProfileHeader.jsx';

export function StudentProfilePage() {
  const { studentId } = useParams();
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [followError, setFollowError] = useState('');

  const [queryInput, setQueryInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searchCursor, setSearchCursor] = useState(null);
  const [searchHasNextPage, setSearchHasNextPage] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchLoadingMore, setSearchLoadingMore] = useState(false);
  const [searchError, setSearchError] = useState('');

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setError(null);
    setFollowError('');
    try {
      const data = studentId
        ? await socialService.getProfile(studentId)
        : await socialService.getMyProfile();
      setProfile(data);
    } catch (err) {
      setError(err);
      setProfile(null);
    } finally {
      setLoading(false);
    }
  }, [studentId]);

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
    if (!studentId) {
      runSearch({ q: '', cursor: null, append: false });
    }
  }, [studentId, runSearch]);

  async function handleProfileFollowToggle({ studentId: targetId, nextFollowing }) {
    if (!profile) return;
    const snapshot = profile;
    setFollowError('');
    setProfile({
      ...profile,
      isFollowing: nextFollowing,
      followersCount: Math.max(0, (profile.followersCount ?? 0) + (nextFollowing ? 1 : -1)),
    });
    try {
      const res = nextFollowing
        ? await socialService.followStudent(targetId)
        : await socialService.unfollowStudent(targetId);
      setProfile((current) =>
        current
          ? {
              ...current,
              isFollowing: res.following,
              followersCount: res.followersCount,
              followingCount: res.followingCount,
            }
          : current
      );
    } catch (err) {
      setProfile(snapshot);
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
    if (profile?.isOwnProfile && viewerDelta !== 0) {
      setProfile((curr) =>
        curr && curr.isOwnProfile
          ? {
              ...curr,
              followingCount: Math.max(0, (curr.followingCount ?? 0) + viewerDelta),
            }
          : curr
      );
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
      if (profile?.isOwnProfile && res.following !== nextFollowing && viewerDelta !== 0) {
        setProfile((curr) =>
          curr && curr.isOwnProfile
            ? {
                ...curr,
                followingCount: Math.max(0, (curr.followingCount ?? 0) - viewerDelta),
              }
            : curr
        );
      }
    } catch (err) {
      setSearchResults(previousItems);
      if (profile?.isOwnProfile && viewerDelta !== 0) {
        setProfile((curr) =>
          curr && curr.isOwnProfile
            ? {
                ...curr,
                followingCount: Math.max(0, (curr.followingCount ?? 0) - viewerDelta),
              }
            : curr
        );
      }
      setSearchError(err.message || 'Unable to update follow status');
    }
  }

  function handleSearchSubmit(event) {
    event.preventDefault();
    runSearch({ q: queryInput.trim(), cursor: null, append: false });
  }

  if (loading) {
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
          onProfileUpdated={setProfile}
          onFollowToggle={handleProfileFollowToggle}
          followError={followError}
        />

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

            {searchHasNextPage && (
              <div>
                <button
                  type="button"
                  className="button secondary"
                  disabled={searchLoadingMore}
                  onClick={() =>
                    runSearch({ q: activeQuery, cursor: searchCursor, append: true })
                  }
                >
                  {searchLoadingMore ? 'Loading...' : 'Load more'}
                </button>
              </div>
            )}
          </Card>
        )}
      </div>
    </PageSection>
  );
}
