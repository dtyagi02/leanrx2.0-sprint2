import { useCallback, useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ApiErrorState } from '@shared/components/ApiErrorState.jsx';
import { Card } from '@shared/components/Card.jsx';
import { EmptyState } from '@shared/components/EmptyState.jsx';
import { PageSection } from '@shared/components/PageHeader.jsx';
import { Skeleton } from '@shared/components/Skeleton.jsx';
import { CommentSection } from '../components/social/CommentSection.jsx';
import { PostCard } from '../components/social/PostCard.jsx';
import {
  deletePostThunk,
  fetchPostByIdThunk,
  togglePostLikeThunk,
  updatePostThunk,
} from '../store/socialSlice.js';

export function PostDetailPage() {
  const { postId } = useParams();
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const post = useSelector((state) => state.social?.activePost);
  const loading = useSelector((state) => Boolean(state.social?.activePostLoading));
  const error = useSelector((state) => state.social?.activePostError);
  const likePending = useSelector((state) =>
    Boolean(state.social?.likePendingByPostId?.[post?.id])
  );

  const loadPost = useCallback(() => {
    dispatch(fetchPostByIdThunk(postId));
  }, [dispatch, postId]);

  useEffect(() => {
    loadPost();
  }, [loadPost]);

  async function handleEdit(id, { title, body }) {
    await dispatch(updatePostThunk({ postId: id, title, body })).unwrap();
  }

  async function handleDelete(id) {
    const targetBackTo =
      post?.scope === 'SUBJECT' && post?.subjectId
        ? `/student/subjects/${post.subjectId}/discussions`
        : '/student/community';
    await dispatch(deletePostThunk(id)).unwrap();
    navigate(targetBackTo, { replace: true });
  }

  async function handleToggleLike(targetPost) {
    await dispatch(
      togglePostLikeThunk({ postId: targetPost.id, nextLiked: !targetPost.likedByMe })
    ).unwrap();
  }

  if (loading && !post) {
    return (
      <PageSection eyebrow="Discussion" title="Loading post...">
        <Skeleton count={2} height={100} />
      </PageSection>
    );
  }

  if (error) {
    if (error.status === 403) {
      return (
        <PageSection eyebrow="Discussion" title="Enrollment required">
          <EmptyState
            title="Enrollment required"
            action={
              <Link className="button" to="/student/subjects">
                Browse Subjects
              </Link>
            }
          >
            You must be enrolled in this subject to view this discussion post.
          </EmptyState>
        </PageSection>
      );
    }

    if (error.status === 404) {
      return (
        <PageSection eyebrow="Discussion" title="Post not found">
          <EmptyState
            title="Post not found"
            action={
              <Link className="button" to="/student/community">
                Back to Community
              </Link>
            }
          >
            This discussion post does not exist or has been removed.
          </EmptyState>
        </PageSection>
      );
    }

    return <ApiErrorState onRetry={loadPost} />;
  }

  if (!post) {
    return null;
  }

  const backHref =
    post.scope === 'SUBJECT' && post.subjectId
      ? `/student/subjects/${post.subjectId}/discussions`
      : '/student/community';
  const backLabel = post.scope === 'SUBJECT' ? 'Back to Course Discussions' : 'Back to Community';
  const isArchived = Boolean(post.scope === 'SUBJECT' && post.subject?.isArchived);

  return (
    <PageSection
      eyebrow={post.scope === 'SUBJECT' ? 'Subject discussion' : 'Community post'}
      title={post.title}
      actions={
        <Link className="button secondary" to={backHref}>
          {backLabel}
        </Link>
      }
    >
      <div className="stack">
        {isArchived && (
          <Card>
            <p role="status" style={{ margin: 0 }}>
              <strong>Archived Subject (Read-only):</strong> Creating, editing, and deleting
              posts, comments, and replies in this subject is disabled.
            </p>
          </Card>
        )}

        <PostCard
          post={post}
          linkToPost={false}
          onEdit={handleEdit}
          onDelete={handleDelete}
          onToggleLike={handleToggleLike}
          likePending={likePending}
        />

        <CommentSection post={post} isArchived={isArchived} />
      </div>
    </PageSection>
  );
}
