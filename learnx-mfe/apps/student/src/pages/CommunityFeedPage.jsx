import { useCallback, useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link } from 'react-router-dom';
import { ApiErrorState } from '@shared/components/ApiErrorState.jsx';
import { EmptyState } from '@shared/components/EmptyState.jsx';
import { PageSection } from '@shared/components/PageHeader.jsx';
import { Skeleton } from '@shared/components/Skeleton.jsx';
import { FeedPagination } from '../components/social/FeedPagination.jsx';
import { PostCard } from '../components/social/PostCard.jsx';
import { PostComposer } from '../components/social/PostComposer.jsx';
import {
  createPostThunk,
  deletePostThunk,
  feedKeyFor,
  fetchPostsFeedThunk,
  togglePostLikeThunk,
  updatePostThunk,
} from '../store/socialSlice.js';

export function CommunityFeedPage() {
  const dispatch = useDispatch();
  const [activeTab, setActiveTab] = useState('general');
  const [queryInput, setQueryInput] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');

  const trimmedSubmittedQ = submittedQuery.trim();
  const key = feedKeyFor({ feed: activeTab, q: trimmedSubmittedQ });
  const feedState = useSelector((state) => state.social?.feedsByKey?.[key]);
  const likePendingByPostId = useSelector((state) => state.social?.likePendingByPostId || {});

  const items = feedState?.items || [];
  const loading = feedState ? feedState.loading : true;
  const loadingMore = Boolean(feedState?.loadingMore);
  const error = feedState?.error || null;
  const appendError = feedState?.appendError || null;
  const hasNextPage = Boolean(feedState?.hasNextPage);
  const nextCursor = feedState?.nextCursor ?? null;

  const loadFeed = useCallback(() => {
    dispatch(
      fetchPostsFeedThunk({
        feed: activeTab,
        q: trimmedSubmittedQ,
        limit: 20,
      })
    );
  }, [dispatch, activeTab, trimmedSubmittedQ]);

  useEffect(() => {
    if (!feedState || feedState.needsRefresh) {
      loadFeed();
    }
  }, [loadFeed, feedState]);

  function handleTabChange(nextTab) {
    if (nextTab === activeTab) return;
    setActiveTab(nextTab);
    setQueryInput('');
    setSubmittedQuery('');
  }

  function handleSearchSubmit(event) {
    event.preventDefault();
    const nextQ = queryInput.trim();
    setSubmittedQuery(nextQ);
    dispatch(
      fetchPostsFeedThunk({
        feed: activeTab,
        q: nextQ,
        limit: 20,
      })
    );
  }

  function handleClearSearch() {
    const hadSubmitted = Boolean(trimmedSubmittedQ);
    setQueryInput('');
    setSubmittedQuery('');
    if (hadSubmitted) {
      dispatch(
        fetchPostsFeedThunk({
          feed: activeTab,
          q: '',
          limit: 20,
        })
      );
    }
  }

  async function handleCreate({ title, body }) {
    await dispatch(
      createPostThunk({
        scope: 'GENERAL',
        subjectId: null,
        title,
        body,
      })
    ).unwrap();
  }

  async function handleEdit(postId, { title, body }) {
    await dispatch(updatePostThunk({ postId, title, body })).unwrap();
  }

  async function handleDelete(postId) {
    await dispatch(deletePostThunk(postId)).unwrap();
  }

  async function handleToggleLike(post) {
    await dispatch(
      togglePostLikeThunk({ postId: post.id, nextLiked: !post.likedByMe })
    ).unwrap();
  }

  const hasSearchFilter = Boolean(trimmedSubmittedQ);

  return (
    <PageSection eyebrow="Student community" title="Community">
      <div className="stack">
        <div
          className="toolbar"
          role="tablist"
          aria-label="Community feed views"
          style={{ marginBottom: 0, justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}
        >
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'general'}
              className={activeTab === 'general' ? 'button' : 'button secondary'}
              onClick={() => handleTabChange('general')}
            >
              General
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'following'}
              className={activeTab === 'following' ? 'button' : 'button secondary'}
              onClick={() => handleTabChange('following')}
            >
              Following
            </button>
          </div>

          <form
            className="toolbar"
            onSubmit={handleSearchSubmit}
            style={{ marginBottom: 0, gap: 8, flex: '1 1 280px', justifyContent: 'flex-end' }}
          >
            <input
              aria-label="Search discussions"
              type="search"
              placeholder={
                activeTab === 'following'
                  ? 'Search following feed...'
                  : 'Search community discussions...'
              }
              maxLength={100}
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              style={{
                flex: '1 1 220px',
                maxWidth: 340,
                padding: '9px 12px',
                border: '1px solid #bfc7d8',
                borderRadius: '7px',
              }}
            />
            <button type="submit" className="button">
              Search
            </button>
            {(queryInput || hasSearchFilter) && (
              <button type="button" className="button secondary" onClick={handleClearSearch}>
                Clear
              </button>
            )}
          </form>
        </div>

        {activeTab === 'general' && (
          <PostComposer
            heading="Share with the Community"
            submitLabel="Publish Post"
            onSubmit={handleCreate}
          />
        )}

        {loading && items.length === 0 ? (
          <Skeleton count={3} height={110} />
        ) : error ? (
          <ApiErrorState onRetry={loadFeed} />
        ) : items.length === 0 ? (
          hasSearchFilter ? (
            <EmptyState
              title="No matching posts"
              action={
                <button type="button" className="button secondary" onClick={handleClearSearch}>
                  Clear search
                </button>
              }
            >
              No discussions in this feed matched &ldquo;{trimmedSubmittedQ}&rdquo;.
            </EmptyState>
          ) : activeTab === 'following' ? (
            <EmptyState
              title="No posts from followed students yet"
              action={
                <Link className="button secondary" to="/student/profile">
                  Find Students
                </Link>
              }
            >
              Follow other students to see their general and shared course discussions here.
            </EmptyState>
          ) : (
            <EmptyState title="No community posts yet">
              Start the conversation by publishing the first community post above.
            </EmptyState>
          )
        ) : (
          <div className="stack">
            {items.map((post) => (
              <PostCard
                key={post.id}
                post={post}
                onEdit={handleEdit}
                onDelete={handleDelete}
                onToggleLike={handleToggleLike}
                likePending={Boolean(likePendingByPostId[post.id])}
              />
            ))}

            <FeedPagination
              hasNextPage={hasNextPage}
              loadingMore={loadingMore}
              error={appendError}
              onLoadMore={() =>
                dispatch(
                  fetchPostsFeedThunk({
                    feed: activeTab,
                    q: trimmedSubmittedQ,
                    limit: 20,
                    cursor: nextCursor,
                    append: true,
                  })
                )
              }
            />
          </div>
        )}
      </div>
    </PageSection>
  );
}
