import { useState } from 'react';
import { Modal } from '@shared/components/Modal.jsx';
import { socialService } from '@shared/services/socialService.js';

export const REPORT_REASONS = [
  { value: 'SPAM', label: 'Spam' },
  { value: 'HARASSMENT', label: 'Harassment' },
  { value: 'HATE_SPEECH', label: 'Hate speech' },
  { value: 'MISINFORMATION', label: 'Misinformation' },
  { value: 'OFF_TOPIC', label: 'Off-topic' },
  { value: 'INAPPROPRIATE_CONTENT', label: 'Inappropriate content' },
  { value: 'OTHER', label: 'Other' },
];

const MAX_DETAILS_LENGTH = 1000;

function formatReportError(err) {
  if (err?.status === 409) {
    return err.message || 'You have already reported this content.';
  }
  if (err?.status === 403) {
    return 'You do not have permission to report this content.';
  }
  if (err?.status === 404) {
    return 'This content is no longer available.';
  }
  return err?.message || 'Unable to submit report.';
}

export function ReportDialog({ targetType, targetId, targetLabel = 'content', onClose }) {
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const titleId = `report-dialog-${targetType}-${targetId}`;
  const reasonId = `report-reason-${targetType}-${targetId}`;
  const detailsId = `report-details-${targetType}-${targetId}`;

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting || submitted) return;

    if (!reason) {
      setError('Please select a report reason.');
      return;
    }

    const trimmedDetails = details.trim();
    if (trimmedDetails.length > MAX_DETAILS_LENGTH) {
      setError(`Details must be at most ${MAX_DETAILS_LENGTH} characters.`);
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      await socialService.submitReport({
        targetType,
        targetId,
        reason,
        details: trimmedDetails,
      });
      setSubmitted(true);
    } catch (err) {
      setError(formatReportError(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal titleId={titleId} title={`Report ${targetLabel}`} onClose={onClose}>
      {submitted ? (
        <div className="stack" style={{ marginTop: 12 }}>
          <div className="notice" role="status" style={{ margin: 0 }}>
            Report submitted. A moderator will review this {targetLabel}.
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button type="button" className="button" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      ) : (
        <form className="stack" onSubmit={handleSubmit} noValidate style={{ marginTop: 12 }}>
          <div className="field">
            <label htmlFor={reasonId}>Reason</label>
            <select
              id={reasonId}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (error) setError('');
              }}
              disabled={submitting}
            >
              <option value="">Select a reason</option>
              {REPORT_REASONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor={detailsId}>Additional details (optional)</label>
            <textarea
              id={detailsId}
              value={details}
              maxLength={MAX_DETAILS_LENGTH}
              placeholder="Provide extra context for the moderator (up to 1000 characters)..."
              onChange={(e) => setDetails(e.target.value)}
              disabled={submitting}
            />
            <small className="muted">
              {details.trim().length} / {MAX_DETAILS_LENGTH}
            </small>
          </div>

          {error && (
            <p className="error-text" role="alert" style={{ margin: 0 }}>
              {error}
            </p>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button
              type="button"
              className="button secondary"
              disabled={submitting}
              onClick={onClose}
            >
              Cancel
            </button>
            <button type="submit" className="button" disabled={submitting}>
              {submitting ? 'Submitting...' : 'Submit Report'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
