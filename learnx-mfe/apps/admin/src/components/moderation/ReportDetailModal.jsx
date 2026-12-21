import { useCallback, useEffect, useState } from 'react';
import { ApiErrorState } from '@shared/components/ApiErrorState.jsx';
import { Badge } from '@shared/components/Badge.jsx';
import { Modal } from '@shared/components/Modal.jsx';
import { Skeleton } from '@shared/components/Skeleton.jsx';
import { moderationService } from '@shared/services/moderationService.js';

function formatTimestamp(value) {
  if (!value) return '';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleString();
}

function statusTone(status) {
  if (status === 'RESOLVED_ACTION_TAKEN' || status === 'ACTIVE') return 'success';
  if (status === 'PENDING' || status === 'HIDDEN') return 'warning';
  if (status === 'REMOVED') return 'danger';
  return 'muted';
}

function getAllowedContentActions(moderationStatus) {
  if (moderationStatus === 'ACTIVE') {
    return [
      { value: 'HIDE_CONTENT', label: 'Hide Content' },
      { value: 'REMOVE_CONTENT', label: 'Remove Content (Permanent)' },
    ];
  }
  if (moderationStatus === 'HIDDEN') {
    return [
      { value: 'RESTORE_CONTENT', label: 'Restore Content to Active' },
      { value: 'REMOVE_CONTENT', label: 'Remove Content (Permanent)' },
    ];
  }
  return [];
}

export function ReportDetailModal({ reportId, onClose, onActionComplete }) {
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const [resolutionNote, setResolutionNote] = useState('');
  const [selectedContentAction, setSelectedContentAction] = useState('');
  const [confirmingRemoveAction, setConfirmingRemoveAction] = useState(null); // 'report' | 'direct' | null
  const [directReason, setDirectReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await moderationService.getReportById(reportId);
      setDetail(data);
      const allowed = getAllowedContentActions(data?.target?.moderationStatus);
      setSelectedContentAction(allowed[0]?.value || '');
    } catch (err) {
      setDetail(null);
      setLoadError(err);
    } finally {
      setLoading(false);
    }
  }, [reportId]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  async function executeReportReview({ status, contentAction = 'NONE', note = '' }) {
    if (!detail || submitting) return;
    setSubmitting(true);
    setActionError('');
    setActionSuccess('');
    try {
      await moderationService.reviewReport(detail.id, {
        status,
        contentAction,
        resolutionNote: note,
        expectedReportStatus: detail.status,
        ...(contentAction !== 'NONE' && detail.target?.moderationStatus
          ? { expectedModerationStatus: detail.target.moderationStatus }
          : {}),
      });
      setConfirmingRemoveAction(null);
      setResolutionNote('');
      setActionSuccess(`Report updated to ${status}.`);
      await loadDetail();
      await onActionComplete?.();
    } catch (err) {
      setActionError(err?.message || 'Unable to update report.');
    } finally {
      setSubmitting(false);
    }
  }

  async function executeDirectModeration(action) {
    if (!detail?.target || submitting) return;
    const trimmedReason = directReason.trim();
    if (!trimmedReason) {
      setActionError('A moderation reason is required.');
      return;
    }
    if (trimmedReason.length > 500) {
      setActionError('Moderation reason must be at most 500 characters.');
      return;
    }

    setSubmitting(true);
    setActionError('');
    setActionSuccess('');
    try {
      if (detail.target.type === 'POST') {
        await moderationService.moderatePost(detail.target.id, {
          action,
          reason: trimmedReason,
          expectedModerationStatus: detail.target.moderationStatus,
        });
      } else {
        await moderationService.moderateComment(detail.target.id, {
          action,
          reason: trimmedReason,
          expectedModerationStatus: detail.target.moderationStatus,
        });
      }
      setConfirmingRemoveAction(null);
      setDirectReason('');
      setActionSuccess(`Content action ${action} applied. Open reports remain open until explicitly updated.`);
      await loadDetail();
      await onActionComplete?.();
    } catch (err) {
      setActionError(err?.message || 'Unable to apply content moderation action.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleDismissReport() {
    const trimmed = resolutionNote.trim();
    if (!trimmed) {
      setActionError('Resolution note is required to dismiss a report.');
      return;
    }
    executeReportReview({ status: 'DISMISSED', contentAction: 'NONE', note: trimmed });
  }

  function handleResolveWithAction() {
    const trimmed = resolutionNote.trim();
    if (!selectedContentAction) {
      setActionError('No content action available for the current moderation state.');
      return;
    }
    if (!trimmed) {
      setActionError('Resolution note is required to resolve a report.');
      return;
    }
    if (selectedContentAction === 'REMOVE_CONTENT' && confirmingRemoveAction !== 'report') {
      setActionError('');
      setConfirmingRemoveAction('report');
      return;
    }
    executeReportReview({
      status: 'RESOLVED_ACTION_TAKEN',
      contentAction: selectedContentAction,
      note: trimmed,
    });
  }

  const target = detail?.target;
  const isReportOpen = detail?.status === 'PENDING' || detail?.status === 'UNDER_REVIEW';
  const allowedActions = getAllowedContentActions(target?.moderationStatus);
  const isTargetRemoved = target?.moderationStatus === 'REMOVED';

  return (
    <Modal titleId={`report-detail-${reportId}`} title="Report Details & Moderation" onClose={onClose}>
      <div className="stack" style={{ marginTop: 14 }}>
        {loading ? (
          <Skeleton count={3} height={80} />
        ) : loadError?.status === 403 ? (
          <p className="error-text" role="alert" style={{ margin: 0 }}>
            Insufficient moderation permissions.
          </p>
        ) : loadError?.status === 404 ? (
          <p className="error-text" role="alert" style={{ margin: 0 }}>
            Report not found or no longer accessible.
          </p>
        ) : loadError ? (
          <ApiErrorState onRetry={loadDetail} />
        ) : detail ? (
          <>
            <div className="card stack" style={{ gap: 8 }}>
              <div className="row" style={{ padding: 0, borderBottom: 0 }}>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <Badge tone={statusTone(detail.status)}>{detail.status}</Badge>
                  <Badge tone="muted">{detail.targetType}</Badge>
                  <Badge tone="neutral">{detail.reason}</Badge>
                </div>
                <small className="muted">{formatTimestamp(detail.createdAt)}</small>
              </div>
              <div className="muted" style={{ fontSize: '0.88rem' }}>
                Report ID: {detail.id} · Reporter:{' '}
                {detail.reporter ? `@${detail.reporter.username}` : 'Former Student'}
              </div>
              {detail.details && (
                <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>
                  <strong>Reporter details:</strong> {detail.details}
                </p>
              )}
              {detail.reviewedAt && (
                <p className="muted" style={{ margin: 0 }}>
                  Reviewed by {detail.reviewedBy ? `@${detail.reviewedBy.username}` : 'Moderator'} on{' '}
                  {formatTimestamp(detail.reviewedAt)} — {detail.resolutionNote}
                </p>
              )}
            </div>

            {target && (
              <div className="card stack" style={{ gap: 8 }}>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <strong>Target {target.type}</strong>
                  <Badge tone={statusTone(target.moderationStatus)}>{target.moderationStatus}</Badge>
                  {target.deletedAt && <Badge tone="muted">Author Soft-Deleted</Badge>}
                  {target.subject && (
                    <Badge tone={target.subject.isArchived ? 'warning' : 'neutral'}>
                      {target.subject.name}
                      {target.subject.isArchived ? ' (Archived)' : ''}
                    </Badge>
                  )}
                </div>
                <div className="muted" style={{ fontSize: '0.88rem' }}>
                  Target ID: {target.id} · Author:{' '}
                  {target.author ? `@${target.author.username}` : 'Former Student'}
                  {target.type === 'COMMENT' && target.parentPostId
                    ? ` · Parent Post: ${target.parentPostTitle || target.parentPostId}`
                    : ''}
                </div>
                {target.title && <h3 style={{ margin: 0 }}>{target.title}</h3>}
                <p style={{ margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                  {target.body}
                </p>
                {target.moderationReason && (
                  <small className="muted">
                    Current moderation reason: {target.moderationReason}
                  </small>
                )}
              </div>
            )}

            {actionSuccess && (
              <div className="notice" role="status" style={{ margin: 0 }}>
                {actionSuccess}
              </div>
            )}

            {actionError && (
              <p className="error-text" role="alert" style={{ margin: 0 }}>
                {actionError}
              </p>
            )}

            {isReportOpen ? (
              <div className="card stack" style={{ gap: 10 }}>
                <h3 style={{ margin: 0 }}>Report Workflow</h3>
                {detail.status === 'PENDING' && (
                  <div>
                    <button
                      type="button"
                      className="button secondary"
                      disabled={submitting}
                      onClick={() => executeReportReview({ status: 'UNDER_REVIEW', contentAction: 'NONE' })}
                    >
                      Mark Under Review
                    </button>
                  </div>
                )}

                <div className="field">
                  <label htmlFor="report-resolution-note">Resolution note</label>
                  <textarea
                    id="report-resolution-note"
                    value={resolutionNote}
                    maxLength={1000}
                    placeholder="Document the moderation decision (required to dismiss or resolve)..."
                    onChange={(e) => setResolutionNote(e.target.value)}
                    disabled={submitting}
                  />
                </div>

                {allowedActions.length > 0 ? (
                  <div className="field">
                    <label htmlFor="report-content-action">Action when resolving report</label>
                    <select
                      id="report-content-action"
                      value={selectedContentAction}
                      onChange={(e) => {
                        setSelectedContentAction(e.target.value);
                        setConfirmingRemoveAction(null);
                      }}
                      disabled={submitting}
                    >
                      {allowedActions.map((act) => (
                        <option key={act.value} value={act.value}>
                          {act.label}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <p className="muted" style={{ margin: 0 }}>
                    Target content is permanently removed; dismiss remaining open reports if no further transition applies.
                  </p>
                )}

                {confirmingRemoveAction === 'report' ? (
                  <div className="toolbar" role="region" aria-label="Confirm permanent removal via report" style={{ marginBottom: 0 }}>
                    <span className="error-text">
                      Permanently remove this {target?.type?.toLowerCase() || 'content'}? This cannot be restored.
                    </span>
                    <button
                      type="button"
                      className="button student-block-button"
                      disabled={submitting}
                      onClick={handleResolveWithAction}
                    >
                      {submitting ? 'Removing...' : 'Confirm Permanent Removal'}
                    </button>
                    <button
                      type="button"
                      className="button secondary"
                      disabled={submitting}
                      onClick={() => setConfirmingRemoveAction(null)}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className="button secondary"
                      disabled={submitting}
                      onClick={handleDismissReport}
                    >
                      Dismiss Report
                    </button>
                    {allowedActions.length > 0 && (
                      <button
                        type="button"
                        className="button"
                        disabled={submitting}
                        onClick={handleResolveWithAction}
                      >
                        Resolve with Action
                      </button>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="card">
                <p className="muted" style={{ margin: 0 }}>
                  This report is closed ({detail.status}). No further report transitions are permitted.
                </p>
              </div>
            )}

            {target && (
              <div className="card stack" style={{ gap: 10 }}>
                <h3 style={{ margin: 0 }}>Direct Content Moderation</h3>
                <p className="muted" style={{ margin: 0, fontSize: '0.86rem' }}>
                  Direct content moderation updates visibility only and does not automatically resolve open reports.
                </p>

                {isTargetRemoved ? (
                  <p className="muted" style={{ margin: 0 }}>
                    Content status is permanently <strong>REMOVED</strong> and cannot be restored.
                  </p>
                ) : (
                  <>
                    <div className="field">
                      <label htmlFor="direct-moderation-reason">Moderation reason</label>
                      <input
                        id="direct-moderation-reason"
                        type="text"
                        value={directReason}
                        maxLength={500}
                        placeholder="Required reason (up to 500 characters)..."
                        onChange={(e) => setDirectReason(e.target.value)}
                        disabled={submitting}
                      />
                    </div>

                    {confirmingRemoveAction === 'direct' ? (
                      <div className="toolbar" role="region" aria-label="Confirm permanent content removal" style={{ marginBottom: 0 }}>
                        <span className="error-text">
                          Permanently remove this {target.type.toLowerCase()} (hides replies if comment)? Cannot be restored.
                        </span>
                        <button
                          type="button"
                          className="button student-block-button"
                          disabled={submitting}
                          onClick={() => executeDirectModeration('REMOVE_CONTENT')}
                        >
                          {submitting ? 'Removing...' : 'Confirm Remove Content'}
                        </button>
                        <button
                          type="button"
                          className="button secondary"
                          disabled={submitting}
                          onClick={() => setConfirmingRemoveAction(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        {target.moderationStatus === 'ACTIVE' && (
                          <button
                            type="button"
                            className="button secondary"
                            disabled={submitting}
                            onClick={() => executeDirectModeration('HIDE_CONTENT')}
                          >
                            Hide Content
                          </button>
                        )}
                        {target.moderationStatus === 'HIDDEN' && (
                          <button
                            type="button"
                            className="button"
                            disabled={submitting}
                            onClick={() => executeDirectModeration('RESTORE_CONTENT')}
                          >
                            Restore Content
                          </button>
                        )}
                        <button
                          type="button"
                          className="button student-block-button"
                          disabled={submitting}
                          onClick={() => {
                            if (!directReason.trim()) {
                              setActionError('A moderation reason is required.');
                              return;
                            }
                            setActionError('');
                            setConfirmingRemoveAction('direct');
                          }}
                        >
                          Remove Content
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            <div className="card stack" style={{ gap: 8 }}>
              <h3 style={{ margin: 0 }}>Target Audit History</h3>
              {detail.auditHistory?.length > 0 ? (
                detail.auditHistory.map((item) => (
                  <div key={item.id} className="row" style={{ fontSize: '0.88rem' }}>
                    <div>
                      <strong>{item.action}</strong> ({item.previousState} → {item.newState}) by{' '}
                      {item.moderatorUsernameSnapshot || 'Moderator'}
                      {item.reason ? ` — ${item.reason}` : ''}
                    </div>
                    <small className="muted">{formatTimestamp(item.createdAt)}</small>
                  </div>
                ))
              ) : (
                <p className="muted" style={{ margin: 0 }}>
                  No moderation audit entries recorded for this target yet.
                </p>
              )}
            </div>
          </>
        ) : null}
      </div>
    </Modal>
  );
}
