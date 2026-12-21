import { EditableCommentBody } from './EditableCommentBody.jsx';

/**
 * Renders 1-level replies grouped beneath a top-level comment.
 * Intentionally never renders reply controls so nesting stops at depth 1.
 */
export function ReplyList({ replies = [], isArchived = false, onEditReply, onDeleteReply }) {
  if (!replies || replies.length === 0) {
    return null;
  }

  return (
    <div
      className="stack"
      aria-label="Replies"
      style={{
        marginTop: 8,
        paddingLeft: 16,
        borderLeft: '2px solid #d5dce9',
        gap: 12,
      }}
    >
      {replies.map((reply) => (
        <div
          key={reply.id}
          style={{
            background: '#f8fafc',
            border: '1px solid #e6ebf4',
            borderRadius: 8,
            padding: 12,
          }}
        >
          <EditableCommentBody
            item={reply}
            canMutate={Boolean(reply.isAuthor && !isArchived)}
            onSaveEdit={(body) => onEditReply(reply.id, body)}
            onDelete={() => onDeleteReply(reply.id)}
          />
        </div>
      ))}
    </div>
  );
}
