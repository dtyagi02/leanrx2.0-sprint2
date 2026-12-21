import { useCallback, useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link, useParams } from 'react-router-dom';
import { ApiErrorState } from '@shared/components/ApiErrorState.jsx';
import { Badge } from '@shared/components/Badge.jsx';
import { Card } from '@shared/components/Card.jsx';
import { EmptyState } from '@shared/components/EmptyState.jsx';
import { PageSection } from '@shared/components/PageHeader.jsx';
import { Skeleton } from '@shared/components/Skeleton.jsx';
import { subjectService } from '@shared/services/subjectService.js';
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

export function SubjectDiscussionsPage() {
  const { subjectId } = useParams();
  const dispatch = useDispatch();
  const key = feedKeyFor({ feed: 'subject', subjectId });
  const feedState = useSelector((state) => state.social?.feedsByKey?.[key]);
  const likePendingByPostId = useSelector((state) => state.social?.likePendingByPostId || {});
  const [subjectMeta, setSubjectMeta] = useState(null);

  const items = feedState?.items || [];
  const loading = feedState ? feedState.loading : true;
  const loadingMore = Boolean(feedState?.loadingMore);
  const error = feedState?.error || null;
  const hasNextPage = Boolean(feedState?.hasNextPage);
  const nextCursor = feedState?.nextCursor ?? null;

  const loadDiscussions = useCallback(async () => {
    dispatch(fetchPostsFeedThunk({ feed: 'subject', subjectId, limit: 20 }));
    try {
      const subject = await subjectService.getById(subjectId);
      if (subject) setSubjectMeta(subject);
    } catch {
      // Feed authorization/error state governs restricted or missing subject handling.
    }
  }, [dispatch, subjectId]);

  useEffect(() => {
    loadDiscussions();
  }, [loadDiscussions]);

  const resolvedSubject = items[0]?.subject || subjectMeta;
  const isArchived = Boolean(resolvedSubject?.isArchived);
  const pageTitle = resolvedSubject?.name
    ? `${resolvedSubject.name} — Discussions`
    : 'Course Discussions';

  async function handleCreate({ title, body }) {
    await dispatch(
      createPostThunk({
        scope: 'SUBJECT',
        subjectId,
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

  if (loading && items.length === 0 && !error) {
    return (
      <PageSection eyebrow="Course discussions" title={pageTitle}>
        <Skeleton count={3} height={100} />
      </PageSection>
    );
  }

  if (error) {
    if (error.status === 403) {
      return (
        <PageSection eyebrow="Course discussions" title="Course Discussions">
          <EmptyState
            title="Enrollment required"
            action={
              <Link className="button" to={`/student/subjects/${subjectId}`}>
                View Course
              </Link>
            }
          >
            You must be enrolled in this subject to view and participate in course discussions.
          </EmptyState>
        </PageSection>
      );
    }

    if (error.status === 404) {
      return (
        <PageSection eyebrow="Course discussions" title="Subject not found">
          <EmptyState
            title="Subject not found"
            action={
              <Link className="button" to="/student/subjects">
                Back to Subjects
              </Link>
            }
          >
            This subject discussion could not be found.
          </EmptyState>
        </PageSection>
      );
    }

    return <ApiErrorState onRetry={loadDiscussions} />;
  }

  return (
    <PageSection
      eyebrow="Course discussions"
      title={pageTitle}
      actions={
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {isArchived && <Badge tone="warning">Archived · Read-only</Badge>}
          <Link className="button secondary" to={`/student/subjects/${subjectId}`}>
            Back to Course
          </Link>
        </div>
      }
    >
      <div className="stack">
        {isArchived ? (
          <Card>
            <p role="status" style={{ margin: 0 }}>
              <strong>Archived Subject (Read-only):</strong> This subject has been archived by an
              administrator. Historical discussions remain readable, while creating, editing, or
              deleting posts is disabled.
            </p>
          </Card>
        ) : (
          <PostComposer
            heading="Start a Subject Discussion"
            submitLabel="Post to Course"
            onSubmit={handleCreate}
          />
        )}

        {items.length === 0 ? (
          <EmptyState title="No discussions yet">
            {isArchived
              ? 'This archived subject has no discussion posts.'
              : 'Be the first enrolled student to start a discussion for this course.'}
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
                        feed: 'subject',
                        subjectId,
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
