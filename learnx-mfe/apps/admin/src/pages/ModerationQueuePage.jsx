import { useCallback, useEffect, useState } from 'react';
import { ApiErrorState } from '@shared/components/ApiErrorState.jsx';
import { Badge } from '@shared/components/Badge.jsx';
import { Card } from '@shared/components/Card.jsx';
import { EmptyState } from '@shared/components/EmptyState.jsx';
import { PageSection } from '@shared/components/PageHeader.jsx';
import { Skeleton } from '@shared/components/Skeleton.jsx';
import { StatCard } from '@shared/components/StatCard.jsx';
import { moderationService } from '@shared/services/moderationService.js';
import { ModerationAuditLogsView } from '../components/moderation/ModerationAuditLogsView.jsx';
import { ReportDetailModal } from '../components/moderation/ReportDetailModal.jsx';

const REPORT_REASONS = [
  'SPAM',
  'HARASSMENT',
  'HATE_SPEECH',
  'MISINFORMATION',
  'OFF_TOPIC',
  'INAPPROPRIATE_CONTENT',
  'OTHER',
];

function formatTimestamp(value) {
  if (!value) return '';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleString();
}

function reportStatusTone(status) {
  if (status === 'RESOLVED_ACTION_TAKEN') return 'success';
  if (status === 'PENDING') return 'warning';
  if (status === 'UNDER_REVIEW') return 'neutral';
  return 'muted';
}

function contentStatusTone(status) {
  if (status === 'ACTIVE') return 'success';
  if (status === 'HIDDEN') return 'warning';
  if (status === 'REMOVED') return 'danger';
  return 'muted';
}

export function ModerationQueuePage() {
  const [activeTab, setActiveTab] = useState('queue');

  const [statusFilter, setStatusFilter] = useState('');
  const [targetTypeFilter, setTargetTypeFilter] = useState('');
  const [reasonFilter, setReasonFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [appliedFilters, setAppliedFilters] = useState({});
  const [filterError, setFilterError] = useState('');

  const [items, setItems] = useState([]);
  const [countsByStatus, setCountsByStatus] = useState({
    PENDING: 0,
    UNDER_REVIEW: 0,
    RESOLVED_ACTION_TAKEN: 0,
    DISMISSED: 0,
  });
  const [nextCursor, setNextCursor] = useState(null);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(null);

  const [selectedReportId, setSelectedReportId] = useState(null);

  const loadReports = useCallback(async (filters, cursor = null, append = false) => {
    if (append) {
      setLoadingMore(true);
    } else {
      setLoading(true);
      setError(null);
    }
    try {
      const page = await moderationService.listReports({
        ...filters,
        limit: 20,
        cursor,
      });
      setItems((prev) => (append ? [...prev, ...page.items] : page.items));
      setCountsByStatus(page.countsByStatus);
      setNextCursor(page.nextCursor);
      setHasNextPage(page.hasNextPage);
    } catch (err) {
      if (!append) {
        setItems([]);
        setError(err);
      } else {
        setFilterError(err?.message || 'Unable to load additional reports.');
      }
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'queue') {
      loadReports(appliedFilters, null, false);
    }
  }, [activeTab, appliedFilters, loadReports]);

  function handleFilterSubmit(event) {
    event.preventDefault();
    if (fromDate && toDate && fromDate > toDate) {
      setFilterError('From date must be on or before To date.');
      return;
    }
    setFilterError('');
    setAppliedFilters({
      status: statusFilter || undefined,
      targetType: targetTypeFilter || undefined,
      reason: reasonFilter || undefined,
      from: fromDate || undefined,
      to: toDate || undefined,
    });
  }

  function handleClearFilters() {
    setStatusFilter('');
    setTargetTypeFilter('');
    setReasonFilter('');
    setFromDate('');
    setToDate('');
    setFilterError('');
    setAppliedFilters({});
  }

  return (
    <PageSection eyebrow="Trust & Safety" title="Social Moderation">
      <div className="tabs" role="tablist" aria-label="Moderation workspace views">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'queue'}
          className={activeTab === 'queue' ? 'tab active' : 'tab'}
          onClick={() => setActiveTab('queue')}
        >
          Report Queue
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'audit'}
          className={activeTab === 'audit' ? 'tab active' : 'tab'}
          onClick={() => setActiveTab('audit')}
        >
          Audit Logs
        </button>
      </div>

      {activeTab === 'audit' ? (
        <ModerationAuditLogsView />
      ) : (
        <div className="stack">
          <div className="grid">
            <StatCard label="Pending" value={countsByStatus.PENDING ?? 0} note="Awaiting triage" />
            <StatCard label="Under Review" value={countsByStatus.UNDER_REVIEW ?? 0} note="In progress" />
            <StatCard label="Action Taken" value={countsByStatus.RESOLVED_ACTION_TAKEN ?? 0} note="Resolved" />
            <StatCard label="Dismissed" value={countsByStatus.DISMISSED ?? 0} note="Closed without action" />
          </div>

          <Card>
            <form className="form-grid" onSubmit={handleFilterSubmit} noValidate>
              <div className="field">
                <label htmlFor="mod-status-filter">Report status</label>
                <select
                  id="mod-status-filter"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                >
                  <option value="">All statuses</option>
                  <option value="PENDING">PENDING</option>
                  <option value="UNDER_REVIEW">UNDER_REVIEW</option>
                  <option value="RESOLVED_ACTION_TAKEN">RESOLVED_ACTION_TAKEN</option>
                  <option value="DISMISSED">DISMISSED</option>
                </select>
              </div>

              <div className="field">
                <label htmlFor="mod-target-filter">Target type</label>
                <select
                  id="mod-target-filter"
                  value={targetTypeFilter}
                  onChange={(e) => setTargetTypeFilter(e.target.value)}
                >
                  <option value="">All targets</option>
                  <option value="POST">POST</option>
                  <option value="COMMENT">COMMENT</option>
                </select>
              </div>

              <div className="field">
                <label htmlFor="mod-reason-filter">Reason</label>
                <select
                  id="mod-reason-filter"
                  value={reasonFilter}
                  onChange={(e) => setReasonFilter(e.target.value)}
                >
                  <option value="">All reasons</option>
                  {REPORT_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div className="field">
                  <label htmlFor="mod-from-filter">From date</label>
                  <input
                    id="mod-from-filter"
                    type="date"
                    value={fromDate}
                    onChange={(e) => setFromDate(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="mod-to-filter">To date</label>
                  <input
                    id="mod-to-filter"
                    type="date"
                    value={toDate}
                    onChange={(e) => setToDate(e.target.value)}
                  />
                </div>
              </div>

              {filterError && (
                <p className="error-text field full" role="alert" style={{ margin: 0 }}>
                  {filterError}
                </p>
              )}

              <div
                className="field full"
                style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}
              >
                <button type="button" className="button secondary" onClick={handleClearFilters}>
                  Clear Filters
                </button>
                <button type="submit" className="button">
                  Apply Filters
                </button>
              </div>
            </form>
          </Card>

          {loading && items.length === 0 ? (
            <Skeleton count={3} height={100} />
          ) : error?.status === 403 ? (
            <EmptyState title="Insufficient moderation permissions">
              Your account does not have social moderation privileges.
            </EmptyState>
          ) : error ? (
            <ApiErrorState onRetry={() => loadReports(appliedFilters, null, false)} />
          ) : items.length === 0 ? (
            <EmptyState title="No reports match your filters">
              Reported posts and comments will appear here for moderation review.
            </EmptyState>
          ) : (
            <div className="stack">
              {items.map((item) => (
                <Card key={item.id} className="stack" style={{ gap: 8 }}>
                  <div
                    className="row"
                    style={{ borderBottom: 0, padding: 0, alignItems: 'flex-start' }}
                  >
                    <div className="stack" style={{ gap: 6 }}>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                        <Badge tone={reportStatusTone(item.status)}>{item.status}</Badge>
                        <Badge tone="muted">{item.targetType}</Badge>
                        <Badge tone="neutral">{item.reason}</Badge>
                        {item.targetModerationStatus && (
                          <Badge tone={contentStatusTone(item.targetModerationStatus)}>
                            Content: {item.targetModerationStatus}
                          </Badge>
                        )}
                        {item.subject && (
                          <Badge tone={item.subject.isArchived ? 'warning' : 'neutral'}>
                            {item.subject.name}
                          </Badge>
                        )}
                      </div>
                      <small className="muted">
                        Report {item.id} · Target {item.targetId} · {formatTimestamp(item.createdAt)}
                      </small>
                    </div>

                    <button
                      type="button"
                      className="button secondary"
                      onClick={() => setSelectedReportId(item.id)}
                    >
                      Inspect Report
                    </button>
                  </div>

                  {item.targetPreview && (
                    <p style={{ margin: 0, overflowWrap: 'anywhere' }}>{item.targetPreview}</p>
                  )}

                  <div className="muted" style={{ fontSize: '0.86rem' }}>
                    Reporter: {item.reporter ? `@${item.reporter.username}` : 'Former Student'} · Author:{' '}
                    {item.targetAuthor ? `@${item.targetAuthor.username}` : 'Former Student'}
                    {item.details ? ` · Details: ${item.details}` : ''}
                  </div>
                </Card>
              ))}

              {hasNextPage && (
                <div>
                  <button
                    type="button"
                    className="button secondary"
                    disabled={loadingMore}
                    onClick={() => loadReports(appliedFilters, nextCursor, true)}
                  >
                    {loadingMore ? 'Loading...' : 'Load more reports'}
                  </button>
                </div>
              )}
            </div>
          )}

          {selectedReportId && (
            <ReportDetailModal
              reportId={selectedReportId}
              onClose={() => setSelectedReportId(null)}
              onActionComplete={() => loadReports(appliedFilters, null, false)}
            />
          )}
        </div>
      )}
    </PageSection>
  );
}
