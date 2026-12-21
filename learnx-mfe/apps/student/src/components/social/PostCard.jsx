import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '@shared/components/Badge.jsx';
import { Card } from '@shared/components/Card.jsx';
import { LikeButton } from './LikeButton.jsx';
import { ReportDialog } from './ReportDialog.jsx';

function formatTimestamp(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
}

export function PostCard({
  post,
  onEdit,
  onDelete,
  onToggleLike,
  likePending = false,
  linkToPost = true,
}) {
  const [editing, setEditing] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [titleDraft, setTitleDraft] = useState(post.title);
  const [bodyDraft, setBodyDraft] = useState(post.body);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [actionError, setActionError] = useState('');

  const isSubjectArchived = Boolean(post.scope === 'SUBJECT' && post.subject?.isArchived);
  const canMutate = Boolean(post.isAuthor && !isSubjectArchived);
  const canReport = Boolean(!post.isAuthor);
  const isEdited =
    Boolean(post.updatedAt && post.createdAt) &&
    new Date(post.updatedAt).getTime() - new Date(post.createdAt).getTime() > 1000;

  function openEdit() {
    setTitleDraft(post.title);
    setBodyDraft(post.body);
    setActionError('');
    setConfirmingDelete(false);
    setEditing(true);
  }

  async function handleSave(event) {
    event.preventDefault();
    const trimmedTitle = titleDraft.trim();
    const trimmedBody = bodyDraft.trim();
    if (!trimmedTitle) {
      setActionError('Title is required');
      return;
    }
    if (trimmedTitle.length > 180) {
      setActionError('Title must be at most 180 characters');
      return;
    }
    if (!trimmedBody) {
      setActionError('Body is required');
      return;
    }
    if (trimmedBody.length > 4000) {
      setActionError('Body must be at most 4000 characters');
      return;
    }

    setSaving(true);
    setActionError('');
    try {
      await onEdit?.(post.id, { title: trimmedTitle, body: trimmedBody });
      setEditing(false);
    } catch (err) {
      setActionError(err?.message || 'Unable to update post');
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDelete() {
    setDeleting(true);
    setActionError('');
    try {
      await onDelete?.(post.id);
    } catch (err) {
      setActionError(err?.message || 'Unable to delete post');
      setDeleting(false);
    }
  }

  return (
    <Card className="stack">
      <div className="row" style={{ alignItems: 'flex-start', borderBottom: 0, padding: 0 }}>
        <div className="stack" style={{ gap: 6 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {post.author ? (
              <Link
                to={`/student/profile/${post.author.id}`}
                style={{ fontWeight: 700, textDecoration: 'none', color: 'inherit' }}
              >
                {post.author.name || post.author.username}{' '}
                <span className="muted">@{post.author.username}</span>
              </Link>
            ) : (
              <span className="muted" style={{ fontWeight: 700 }}>
                Former Student
              </span>
            )}
            <Badge tone={post.scope === 'SUBJECT' ? 'neutral' : 'success'}>
              {post.scope === 'SUBJECT' ? post.subject?.name || 'Subject Discussion' : 'General'}
            </Badge>
            {isSubjectArchived && <Badge tone="warning">Archived · Read-only</Badge>}
          </div>
          <small className="muted">
            {formatTimestamp(post.createdAt)}
            {isEdited ? ' · Edited' : ''}
          </small>
        </div>

        {(canMutate || canReport) && !editing && (
          <div style={{ display: 'flex', gap: 8 }}>
            {canMutate && onEdit && (
              <button type="button" className="button secondary" onClick={openEdit}>
                Edit
              </button>
            )}
            {canMutate && onDelete && !confirmingDelete && (
              <button
                type="button"
                className="button secondary"
                onClick={() => {
                  setActionError('');
                  setConfirmingDelete(true);
                }}
              >
                Delete
              </button>
            )}
            {canReport && (
              <button
                type="button"
                className="button secondary"
                onClick={() => setReporting(true)}
              >
                Report
              </button>
            )}
          </div>
        )}
      </div>

      {editing ? (
        <form className="stack" onSubmit={handleSave} noValidate>
          <div className="field">
            <label htmlFor={`edit-title-${post.id}`}>Title</label>
            <input
              id={`edit-title-${post.id}`}
              type="text"
              value={titleDraft}
              maxLength={180}
              onChange={(e) => setTitleDraft(e.target.value)}
              disabled={saving}
            />
          </div>
          <div className="field">
            <label htmlFor={`edit-body-${post.id}`}>Body</label>
            <textarea
              id={`edit-body-${post.id}`}
              value={bodyDraft}
              maxLength={4000}
              onChange={(e) => setBodyDraft(e.target.value)}
              disabled={saving}
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button
              type="button"
              className="button secondary"
              disabled={saving}
              onClick={() => setEditing(false)}
            >
              Cancel
            </button>
            <button type="submit" className="button" disabled={saving}>
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      ) : (
        <div className="stack" style={{ gap: 8 }}>
          <h3 style={{ margin: 0 }}>
            {linkToPost ? (
              <Link
                to={`/student/posts/${post.id}`}
                style={{ textDecoration: 'none', color: 'inherit' }}
              >
                {post.title}
              </Link>
            ) : (
              post.title
            )}
          </h3>
          <p style={{ margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
            {post.body}
          </p>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
            <LikeButton
              liked={Boolean(post.likedByMe)}
              count={post.likesCount ?? 0}
              pending={likePending}
              disabled={isSubjectArchived}
              onToggle={async () => {
                if (!onToggleLike) return;
                setActionError('');
                try {
                  await onToggleLike(post);
                } catch (err) {
                  setActionError(err?.message || 'Unable to update like');
                }
              }}
            />
            {linkToPost ? (
              <Link
                to={`/student/posts/${post.id}`}
                className="muted"
                style={{ fontSize: '0.88rem', textDecoration: 'none' }}
              >
                {post.commentsCount ?? 0} {post.commentsCount === 1 ? 'comment' : 'comments'}
              </Link>
            ) : (
              <span className="muted" style={{ fontSize: '0.88rem' }}>
                {post.commentsCount ?? 0} {post.commentsCount === 1 ? 'comment' : 'comments'}
              </span>
            )}
          </div>
        </div>
      )}

      {confirmingDelete && (
        <div
          className="toolbar"
          role="region"
          aria-label="Confirm post deletion"
          style={{ marginBottom: 0, alignItems: 'center' }}
        >
          <span className="muted">Delete this post?</span>
          <button
            type="button"
            className="button student-block-button"
            disabled={deleting}
            onClick={handleConfirmDelete}
          >
            {deleting ? 'Deleting...' : 'Confirm Delete'}
          </button>
          <button
            type="button"
            className="button secondary"
            disabled={deleting}
            onClick={() => setConfirmingDelete(false)}
          >
            Cancel
          </button>
        </div>
      )}

      {actionError && (
        <p className="error-text" role="alert" style={{ margin: 0 }}>
          {actionError}
        </p>
      )}

      {reporting && (
        <ReportDialog
          targetType="POST"
          targetId={post.id}
          targetLabel="post"
          onClose={() => setReporting(false)}
        />
      )}
    </Card>
  );
}
