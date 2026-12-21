import { useState } from 'react';
import { Card } from '@shared/components/Card.jsx';

export function PostComposer({
  onSubmit,
  heading = 'New Post',
  submitLabel = 'Publish Post',
  disabled = false,
  disabledNotice = '',
}) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (disabled) {
    return disabledNotice ? (
      <Card>
        <p className="muted" role="status" style={{ margin: 0 }}>
          {disabledNotice}
        </p>
      </Card>
    ) : null;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const trimmedTitle = title.trim();
    const trimmedBody = body.trim();

    if (!trimmedTitle) {
      setError('Title is required');
      return;
    }
    if (trimmedTitle.length > 180) {
      setError('Title must be at most 180 characters');
      return;
    }
    if (!trimmedBody) {
      setError('Body is required');
      return;
    }
    if (trimmedBody.length > 4000) {
      setError('Body must be at most 4000 characters');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      await onSubmit({ title: trimmedTitle, body: trimmedBody });
      setTitle('');
      setBody('');
    } catch (err) {
      setError(err?.message || 'Unable to publish post');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card className="stack">
      <h2 style={{ margin: 0 }}>{heading}</h2>
      <form className="stack" onSubmit={handleSubmit} noValidate>
        <div className="field">
          <label htmlFor="post-composer-title">Title</label>
          <input
            id="post-composer-title"
            type="text"
            value={title}
            maxLength={180}
            placeholder="Share a question, insight, or study tip..."
            onChange={(e) => setTitle(e.target.value)}
            disabled={submitting}
          />
          <small className="muted">{title.trim().length} / 180</small>
        </div>

        <div className="field">
          <label htmlFor="post-composer-body">Body</label>
          <textarea
            id="post-composer-body"
            value={body}
            maxLength={4000}
            placeholder="Write your discussion post..."
            onChange={(e) => setBody(e.target.value)}
            disabled={submitting}
          />
          <small className="muted">{body.trim().length} / 4000</small>
        </div>

        {error && (
          <p className="error-text" role="alert" style={{ margin: 0 }}>
            {error}
          </p>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button type="submit" className="button" disabled={submitting}>
            {submitting ? 'Publishing...' : submitLabel}
          </button>
        </div>
      </form>
    </Card>
  );
}
