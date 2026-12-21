import { useCallback, useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { ApiErrorState } from '@shared/components/ApiErrorState.jsx';
import { Card } from '@shared/components/Card.jsx';
import { EmptyState } from '@shared/components/EmptyState.jsx';
import { Skeleton } from '@shared/components/Skeleton.jsx';
import {
  createCommentThunk,
  createReplyThunk,
  deleteCommentThunk,
  fetchCommentsThunk,
  updateCommentThunk,
} from '../../store/socialSlice.js';
import { CommentItem } from './CommentItem.jsx';

export function CommentSection({ post, isArchived = false }) {
  const dispatch = useDispatch();
  const commentState = useSelector((state) => state.social?.commentsByPostId?.[post.id]);

  const items = commentState?.items || [];
  const loading = commentState ? commentState.loading : true;
  const loadingMore = Boolean(commentState?.loadingMore);
  const error = commentState?.error || null;
  const hasNextPage = Boolean(commentState?.hasNextPage);
  const nextCursor = commentState?.nextCursor ?? null;

  const [commentBody, setCommentBody] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [commentActionError, setCommentActionError] = useState('');

  const loadComments = useCallback(() => {
    dispatch(fetchCommentsThunk({ postId: post.id, limit: 20 }));
  }, [dispatch, post.id]);

  useEffect(() => {
    loadComments();
  }, [loadComments]);

  async function handleCreateComment(event) {
    event.preventDefault();
    const trimmed = commentBody.trim();
    if (!trimmed) {
      setSubmitError('Comment body is required');
      return;
    }
    if (trimmed.length > 2000) {
      setSubmitError('Comment must be at most 2000 characters');
      return;
    }

    setSubmitting(true);
    setSubmitError('');
    try {
      await dispatch(createCommentThunk({ postId: post.id, body: trimmed })).unwrap();
      setCommentBody('');
    } catch (err) {
      setSubmitError(err?.message || 'Unable to post comment');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateReply(parentCommentId, body) {
    await dispatch(createReplyThunk({ postId: post.id, parentCommentId, body })).unwrap();
  }

  async function handleEditComment(commentId, parentCommentId, body) {
    try {
      await dispatch(
        updateCommentThunk({ postId: post.id, commentId, parentCommentId, body })
      ).unwrap();
    } catch (err) {
      throw new Error(err?.error?.message || err?.message || 'Unable to update comment');
    }
  }

  async function handleDeleteComment(commentId, parentCommentId) {
    setCommentActionError('');
    try {
      await dispatch(
        deleteCommentThunk({ postId: post.id, commentId, parentCommentId })
      ).unwrap();
    } catch (err) {
      const msg = err?.error?.message || err?.message || 'Unable to delete comment';
      setCommentActionError(msg);
      throw new Error(msg);
    }
  }

  const totalCount = post.commentsCount ?? items.length;

  return (
    <div className="stack">
      <Card className="stack">
        <h2 style={{ margin: 0 }}>Comments ({totalCount})</h2>

        {isArchived ? (
          <p className="muted" style={{ margin: 0 }}>
            Commenting and replying are disabled for archived subjects.
          </p>
        ) : (
          <form className="stack" onSubmit={handleCreateComment} noValidate>
            <div className="field">
              <label htmlFor="new-comment-body">Add a comment</label>
              <textarea
                id="new-comment-body"
                value={commentBody}
                maxLength={2000}
                placeholder="Share your thoughts or ask a follow-up question..."
                onChange={(e) => setCommentBody(e.target.value)}
                disabled={submitting}
              />
              <small className="muted">{commentBody.trim().length} / 2000</small>
            </div>
            {submitError && (
              <p className="error-text" role="alert" style={{ margin: 0 }}>
                {submitError}
              </p>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="submit" className="button" disabled={submitting}>
                {submitting ? 'Posting...' : 'Post Comment'}
              </button>
            </div>
          </form>
        )}
      </Card>

      {loading && items.length === 0 ? (
        <Skeleton count={2} height={90} />
      ) : error ? (
        <ApiErrorState onRetry={loadComments} />
      ) : items.length === 0 ? (
        <EmptyState title="No comments yet">
          {isArchived
            ? 'No comments were posted before this subject was archived.'
            : 'Be the first to comment on this post.'}
        </EmptyState>
      ) : (
        <div className="stack">
          {commentActionError && (
            <p className="error-text" role="alert" style={{ margin: 0 }}>
              {commentActionError}
            </p>
          )}
          {items.map((comment) => (
            <CommentItem
              key={comment.id}
              comment={comment}
              isArchived={isArchived}
              onCreateReply={handleCreateReply}
              onEditComment={handleEditComment}
              onDeleteComment={handleDeleteComment}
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
                    fetchCommentsThunk({
                      postId: post.id,
                      limit: 20,
                      cursor: nextCursor,
                      append: true,
                    })
                  )
                }
              >
                {loadingMore ? 'Loading...' : 'Load more comments'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
