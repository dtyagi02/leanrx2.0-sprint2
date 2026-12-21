import { useCallback, useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { ApiErrorState } from '@shared/components/ApiErrorState.jsx';
import { EmptyState } from '@shared/components/EmptyState.jsx';
import { PageSection } from '@shared/components/PageHeader.jsx';
import { Skeleton } from '@shared/components/Skeleton.jsx';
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
  const key = feedKeyFor({ feed: 'general' });
  const feedState = useSelector((state) => state.social?.feedsByKey?.[key]);
  const likePendingByPostId = useSelector((state) => state.social?.likePendingByPostId || {});

  const items = feedState?.items || [];
  const loading = feedState ? feedState.loading : true;
  const loadingMore = Boolean(feedState?.loadingMore);
  const error = feedState?.error || null;
  const hasNextPage = Boolean(feedState?.hasNextPage);
  const nextCursor = feedState?.nextCursor ?? null;

  const loadFeed = useCallback(() => {
    dispatch(fetchPostsFeedThunk({ feed: 'general', limit: 20 }));
  }, [dispatch]);

  useEffect(() => {
    loadFeed();
  }, [loadFeed]);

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

  return (
    <PageSection eyebrow="Student community" title="Community">
      <div className="stack">
        <PostComposer
          heading="Share with the Community"
          submitLabel="Publish Post"
          onSubmit={handleCreate}
        />

        {loading && items.length === 0 ? (
          <Skeleton count={3} height={110} />
        ) : error ? (
          <ApiErrorState onRetry={loadFeed} />
        ) : items.length === 0 ? (
          <EmptyState title="No community posts yet">
            Start the conversation by publishing the first community post above.
          </EmptyState>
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

            {hasNextPage && (
              <div>
                <button
                  type="button"
                  className="button secondary"
                  disabled={loadingMore}
                  onClick={() =>
                    dispatch(
                      fetchPostsFeedThunk({
                        feed: 'general',
                        limit: 20,
                        cursor: nextCursor,
                        append: true,
                      })
                    )
                  }
                >
                  {loadingMore ? 'Loading...' : 'Load more'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </PageSection>
  );
}
