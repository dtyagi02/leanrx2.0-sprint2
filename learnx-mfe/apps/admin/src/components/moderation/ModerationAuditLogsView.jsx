import { useCallback, useEffect, useState } from 'react';
import { ApiErrorState } from '@shared/components/ApiErrorState.jsx';
import { Badge } from '@shared/components/Badge.jsx';
import { Card } from '@shared/components/Card.jsx';
import { EmptyState } from '@shared/components/EmptyState.jsx';
import { Skeleton } from '@shared/components/Skeleton.jsx';
import { moderationService } from '@shared/services/moderationService.js';

const AUDIT_ACTION_OPTIONS = [
  { value: 'HIDE_CONTENT', label: 'Hide Content' },
  { value: 'RESTORE_CONTENT', label: 'Restore Content' },
  { value: 'REMOVE_CONTENT', label: 'Remove Content' },
  { value: 'MARK_UNDER_REVIEW', label: 'Mark Under Review' },
  { value: 'DISMISS_REPORT', label: 'Dismiss Report' },
];

function formatTimestamp(value) {
  if (!value) return '';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleString();
}

function actionTone(action) {
  if (action === 'REMOVE_CONTENT') return 'danger';
  if (action === 'HIDE_CONTENT') return 'warning';
  if (action === 'RESTORE_CONTENT') return 'success';
  return 'muted';
}

export function ModerationAuditLogsView() {
  const [targetType, setTargetType] = useState('');
  const [action, setAction] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [appliedFilters, setAppliedFilters] = useState({});
  const [filterError, setFilterError] = useState('');

  const [items, setItems] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(null);

  const loadAuditLogs = useCallback(async (filters, cursor = null, append = false) => {
    if (append) {
      setLoadingMore(true);
    } else {
      setLoading(true);
      setError(null);
    }
    try {
      const page = await moderationService.listAuditLogs({
        ...filters,
        limit: 20,
        cursor,
      });
      setItems((prev) => (append ? [...prev, ...page.items] : page.items));
      setNextCursor(page.nextCursor);
      setHasNextPage(page.hasNextPage);
    } catch (err) {
      if (!append) {
        setItems([]);
        setError(err);
      } else {
        setFilterError(err?.message || 'Unable to load more audit logs.');
      }
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    loadAuditLogs(appliedFilters, null, false);
  }, [appliedFilters, loadAuditLogs]);

  function handleFilterSubmit(event) {
    event.preventDefault();
    if (fromDate && toDate && fromDate > toDate) {
      setFilterError('From date must be on or before To date.');
      return;
    }
    setFilterError('');
    setAppliedFilters({
      targetType: targetType || undefined,
      action: action || undefined,
      from: fromDate || undefined,
      to: toDate || undefined,
    });
  }

  function handleClear() {
    setTargetType('');
    setAction('');
    setFromDate('');
    setToDate('');
    setFilterError('');
    setAppliedFilters({});
  }

  return (
    <div className="stack">
      <Card>
        <form className="form-grid" onSubmit={handleFilterSubmit} noValidate>
          <div className="field">
            <label htmlFor="audit-target-type">Target type</label>
            <select
              id="audit-target-type"
              value={targetType}
              onChange={(e) => setTargetType(e.target.value)}
            >
              <option value="">All target types</option>
              <option value="POST">Post</option>
              <option value="COMMENT">Comment</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="audit-action">Moderation action</label>
            <select
              id="audit-action"
              value={action}
              onChange={(e) => setAction(e.target.value)}
            >
              <option value="">All actions</option>
              {AUDIT_ACTION_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="audit-from">From date</label>
            <input
              id="audit-from"
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="audit-to">To date</label>
            <input
              id="audit-to"
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
            />
          </div>

          {filterError && (
            <p className="error-text field full" role="alert" style={{ margin: 0 }}>
              {filterError}
            </p>
          )}

          <div className="field full" style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button type="button" className="button secondary" onClick={handleClear}>
              Clear Filters
            </button>
            <button type="submit" className="button">
              Apply Audit Filters
            </button>
          </div>
        </form>
      </Card>

      {loading && items.length === 0 ? (
        <Skeleton count={3} height={90} />
      ) : error?.status === 403 ? (
        <EmptyState title="Insufficient moderation permissions">
          Your account does not have social moderation privileges.
        </EmptyState>
      ) : error ? (
        <ApiErrorState onRetry={() => loadAuditLogs(appliedFilters, null, false)} />
      ) : items.length === 0 ? (
        <EmptyState title="No audit entries found">
          Moderation actions and report reviews appear here once performed.
        </EmptyState>
      ) : (
        <div className="stack">
          {items.map((entry) => (
            <Card key={entry.id} className="stack" style={{ gap: 8 }}>
              <div className="row" style={{ borderBottom: 0, padding: 0, alignItems: 'flex-start' }}>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <Badge tone={actionTone(entry.action)}>{entry.action}</Badge>
                  <Badge tone="muted">{entry.targetType}</Badge>
                  <span className="muted" style={{ fontSize: '0.84rem' }}>
                    Target: {entry.targetExternalId}
                  </span>
                </div>
                <small className="muted">{formatTimestamp(entry.createdAt)}</small>
              </div>

              <div className="muted" style={{ fontSize: '0.88rem' }}>
                Moderator: <strong>{entry.moderatorUsernameSnapshot || 'unknown'}</strong> · State:{' '}
                <strong>
                  {entry.previousState} → {entry.newState}
                </strong>
                {entry.reportExternalId ? ` · Report: ${entry.reportExternalId}` : ''}
                {entry.targetSubjectNameSnapshot ? ` · Subject: ${entry.targetSubjectNameSnapshot}` : ''}
              </div>

              {entry.reason && (
                <p style={{ margin: 0 }}>
                  <strong>Reason:</strong> {entry.reason}
                </p>
              )}

              {(entry.targetTitleSnapshot || entry.targetBodySnapshot) && (
                <div className="review" style={{ margin: 0 }}>
                  {entry.targetTitleSnapshot && (
                    <div style={{ fontWeight: 700, marginBottom: 4 }}>{entry.targetTitleSnapshot}</div>
                  )}
                  <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                    {entry.targetBodySnapshot}
                  </div>
                </div>
              )}
            </Card>
          ))}

          {hasNextPage && (
            <div>
              <button
                type="button"
                className="button secondary"
                disabled={loadingMore}
                onClick={() => loadAuditLogs(appliedFilters, nextCursor, true)}
              >
                {loadingMore ? 'Loading...' : 'Load more audit logs'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
