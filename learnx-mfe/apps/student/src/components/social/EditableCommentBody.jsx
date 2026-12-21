import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ReportDialog } from './ReportDialog.jsx';

function formatTimestamp(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
}

export function EditableCommentBody({
  item,
  canMutate,
  onSaveEdit,
  onDelete,
  extraActions = null,
}) {
  const [editing, setEditing] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [draft, setDraft] = useState(item.body);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [error, setError] = useState('');

  if (item?.isDeleted) {
    return null;
  }

  const canReport = Boolean(!item.isAuthor);

  const isEdited =
    Boolean(item.updatedAt && item.createdAt) &&
    new Date(item.updatedAt).getTime() - new Date(item.createdAt).getTime() > 1000;

  async function handleSave(event) {
    event.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) {
      setError('Comment body is required');
      return;
    }
    if (trimmed.length > 2000) {
      setError('Comment must be at most 2000 characters');
      return;
    }

    setSaving(true);
    setError('');
    try {
      await onSaveEdit(trimmed);
      setEditing(false);
    } catch (err) {
      setError(err?.message || 'Unable to update comment');
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDelete() {
    setDeleting(true);
    setError('');
    try {
      await onDelete();
    } catch (err) {
      setError(err?.message || 'Unable to delete comment');
      setDeleting(false);
    }
  }

  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="row" style={{ alignItems: 'flex-start', borderBottom: 0, padding: 0 }}>
        <div>
          {item.author ? (
            <Link
              to={`/student/profile/${item.author.id}`}
              style={{ fontWeight: 700, textDecoration: 'none', color: 'inherit' }}
            >
              {item.author.name || item.author.username}{' '}
              <span className="muted">@{item.author.username}</span>
            </Link>
          ) : (
            <span className="muted" style={{ fontWeight: 700 }}>
              Former Student
            </span>
          )}
          <div>
            <small className="muted">
              {formatTimestamp(item.createdAt)}
              {isEdited ? ' · Edited' : ''}
            </small>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {extraActions}
          {canMutate && !editing && (
            <>
              <button
                type="button"
                className="button secondary"
                onClick={() => {
                  setDraft(item.body);
                  setError('');
                  setConfirmingDelete(false);
                  setEditing(true);
                }}
              >
                Edit
              </button>
              {!confirmingDelete && (
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => {
                    setError('');
                    setConfirmingDelete(true);
                  }}
                >
                  Delete
                </button>
              )}
            </>
          )}
          {canReport && !editing && (
            <button
              type="button"
              className="button secondary"
              onClick={() => setReporting(true)}
            >
              Report
            </button>
          )}
        </div>
      </div>

      {editing ? (
        <form className="stack" onSubmit={handleSave} noValidate>
          <div className="field">
            <label htmlFor={`edit-comment-${item.id}`}>Edit comment</label>
            <textarea
              id={`edit-comment-${item.id}`}
              value={draft}
              maxLength={2000}
              onChange={(e) => setDraft(e.target.value)}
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
              {saving ? 'Saving...' : 'Save'}
            </button>
          </div>
        </form>
      ) : (
        <p style={{ margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{item.body}</p>
      )}

      {reporting && (
        <ReportDialog
          targetType="COMMENT"
          targetId={item.id}
          targetLabel="comment"
          onClose={() => setReporting(false)}
        />
      )}

      {confirmingDelete && (
        <div
          className="toolbar"
          role="region"
          aria-label="Confirm comment deletion"
          style={{ marginBottom: 0, alignItems: 'center' }}
        >
          <span className="muted">Delete this comment?</span>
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

      {error && (
        <p className="error-text" role="alert" style={{ margin: 0 }}>
          {error}
        </p>
      )}
    </div>
  );
}
