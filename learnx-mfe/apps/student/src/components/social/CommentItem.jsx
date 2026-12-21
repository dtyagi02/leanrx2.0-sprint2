import { useState } from 'react';
import { Card } from '@shared/components/Card.jsx';
import { EditableCommentBody } from './EditableCommentBody.jsx';
import { ReplyList } from './ReplyList.jsx';

export function CommentItem({
  comment,
  isArchived = false,
  onCreateReply,
  onEditComment,
  onDeleteComment,
}) {
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyBody, setReplyBody] = useState('');
  const [replySubmitting, setReplySubmitting] = useState(false);
  const [replyError, setReplyError] = useState('');

  const canReply = Boolean(comment.canReply && !comment.isDeleted && !isArchived);
  const canMutate = Boolean(comment.isAuthor && !comment.isDeleted && !isArchived);

  async function handleReplySubmit(event) {
    event.preventDefault();
    const trimmed = replyBody.trim();
    if (!trimmed) {
      setReplyError('Reply body is required');
      return;
    }
    if (trimmed.length > 2000) {
      setReplyError('Reply must be at most 2000 characters');
      return;
    }

    setReplySubmitting(true);
    setReplyError('');
    try {
      await onCreateReply(comment.id, trimmed);
      setReplyBody('');
      setReplyOpen(false);
    } catch (err) {
      setReplyError(err?.message || 'Unable to post reply');
    } finally {
      setReplySubmitting(false);
    }
  }

  return (
    <Card className="stack">
      <EditableCommentBody
        item={comment}
        canMutate={canMutate}
        onSaveEdit={(body) => onEditComment(comment.id, null, body)}
        onDelete={() => onDeleteComment(comment.id, null)}
        extraActions={
          canReply ? (
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                setReplyError('');
                setReplyOpen((open) => !open);
              }}
            >
              {replyOpen ? 'Close Reply' : 'Reply'}
            </button>
          ) : null
        }
      />

      {canReply && replyOpen && (
        <form
          className="stack"
          onSubmit={handleReplySubmit}
          noValidate
          style={{
            marginTop: 6,
            paddingLeft: 16,
            borderLeft: '2px solid #cbd5e1',
          }}
        >
          <div className="field">
            <label htmlFor={`reply-input-${comment.id}`}>Write a reply</label>
            <textarea
              id={`reply-input-${comment.id}`}
              value={replyBody}
              maxLength={2000}
              placeholder="Write a reply..."
              onChange={(e) => setReplyBody(e.target.value)}
              disabled={replySubmitting}
            />
            <small className="muted">{replyBody.trim().length} / 2000</small>
          </div>
          {replyError && (
            <p className="error-text" role="alert" style={{ margin: 0 }}>
              {replyError}
            </p>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button
              type="button"
              className="button secondary"
              disabled={replySubmitting}
              onClick={() => setReplyOpen(false)}
            >
              Cancel
            </button>
            <button type="submit" className="button" disabled={replySubmitting}>
              {replySubmitting ? 'Posting Reply...' : 'Post Reply'}
            </button>
          </div>
        </form>
      )}

      <ReplyList
        replies={comment.replies || []}
        isArchived={isArchived}
        onEditReply={(replyId, body) => onEditComment(replyId, comment.id, body)}
        onDeleteReply={(replyId) => onDeleteComment(replyId, comment.id)}
      />
    </Card>
  );
}
