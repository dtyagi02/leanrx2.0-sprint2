// One topic: its resources, resource/topic completion actions, and quiz launch.

import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { ExternalLink, ArrowRight, CheckCircle2 } from 'lucide-react';
import { PageSection } from '@shared/components/PageHeader.jsx';
import { ApiErrorState } from '@shared/components/ApiErrorState.jsx';
import { Card } from '@shared/components/Card.jsx';
import { Badge, toneForLevel } from '@shared/components/Badge.jsx';
import { EmptyState } from '@shared/components/EmptyState.jsx';
import { Skeleton } from '@shared/components/Skeleton.jsx';
import { progressService } from '@shared/services/progressService.js';
import { topicService } from '@shared/services/topicService.js';
import { useLearnxData } from '../useLearnxData.js';

export function TopicPage() {
  const { topicId } = useParams();
  const { data, error, refresh, completeResource, completeTopic } = useLearnxData();
  const [accessState, setAccessState] = useState(null);
  const [busyResourceId, setBusyResourceId] = useState(null);
  const [completingTopic, setCompletingTopic] = useState(false);
  const [actionMessage, setActionMessage] = useState(null);
  const [actionError, setActionError] = useState(null);

  const topic = data?.report?.topics?.find((t) => t.id === topicId) || null;

  useEffect(() => {
    if (!data || topic) {
      setAccessState(null);
      return undefined;
    }

    let cancelled = false;
    topicService.getById(topicId).catch((err) => {
      if (!cancelled) {
        setAccessState(err?.status === 403 ? 'forbidden' : 'not_found');
      }
    });

    return () => {
      cancelled = true;
    };
  }, [data, topic, topicId]);

  if (error) return <PageSection eyebrow="Topic" title="Connection problem"><ApiErrorState onRetry={refresh} /></PageSection>;

  if (!data) return <PageSection eyebrow="Topic" title="Loading&hellip;"><Skeleton count={3} /></PageSection>;

  if (!topic) {
    if (accessState === 'forbidden') {
      return (
        <PageSection eyebrow="Topic" title="Enrollment required">
          <EmptyState
            title="Enrollment required"
            action={<Link className="button" to="/student/subjects">Browse Subjects</Link>}
          >
            Enroll in this subject first to unlock topic resources and quizzes.
          </EmptyState>
        </PageSection>
      );
    }

    return <EmptyState title="Topic not found">This topic may have been removed.</EmptyState>;
  }

  const resources = data.resources.filter((r) => r.topicId === topicId);
  const lessonProgress = (data.progress || []).find((entry) => entry.topicId === topicId);
  const completedResourceIds = new Set((lessonProgress?.completedResourceIds || []).map(String));
  const topicCompleted = Boolean(lessonProgress?.completed);

  async function handleCompleteResource(resourceId) {
    setBusyResourceId(resourceId);
    setActionError(null);
    setActionMessage(null);
    try {
      if (completeResource) {
        await completeResource(resourceId);
      } else {
        await progressService.completeResource(resourceId);
        await refresh();
      }
      setActionMessage('Resource marked as completed.');
    } catch (err) {
      setActionError(err?.message || 'Unable to mark resource complete.');
    } finally {
      setBusyResourceId(null);
    }
  }

  async function handleCompleteTopic() {
    setCompletingTopic(true);
    setActionError(null);
    setActionMessage(null);
    try {
      if (completeTopic) {
        await completeTopic(topic.id);
      } else {
        await progressService.completeTopic(topic.id);
        await refresh();
      }
      setActionMessage('Topic marked as completed.');
    } catch (err) {
      setActionError(err?.message || 'Topic does not meet completion requirements yet.');
    } finally {
      setCompletingTopic(false);
    }
  }

  return (
    <PageSection
      eyebrow="Topic"
      title={topic.name}
      actions={(
        <div className="toolbar" style={{ gap: 8 }}>
          {topicCompleted && <Badge tone="success">Topic Completed</Badge>}
          <Badge tone={toneForLevel(topic.level)}>{topic.level}</Badge>
        </div>
      )}
    >
      <Card>
        <p>{topic.description}</p>
        <p className="muted">
          {topic.estimatedMinutes || 15} min
          {topic.difficulty ? ` · ${topic.difficulty}` : ''}
          {' '}· Prerequisites: {topic.prerequisites || 'None'}
        </p>
        {resources.length > 0 && (
          <p className="muted" style={{ marginTop: 6 }}>
            Resources completed: {completedResourceIds.size} of {resources.length}
          </p>
        )}
        {actionMessage && <p className="notice" style={{ marginTop: 10 }}>{actionMessage}</p>}
        {actionError && <p role="alert" className="tag danger" style={{ marginTop: 10 }}>{actionError}</p>}
        <div className="toolbar" style={{ marginTop: 14, gap: 12, flexWrap: 'wrap' }}>
          <Link className="button" to={`/student/quiz/${topic.id}`}>
            {topic.level === 'Not started' ? 'Start your first quiz' : 'Take a quiz'} <ArrowRight size={17} />
          </Link>
          {!topicCompleted && (
            <button
              type="button"
              className="button secondary"
              disabled={completingTopic}
              onClick={handleCompleteTopic}
            >
              {completingTopic ? 'Checking\u2026' : 'Mark Topic Complete'}
            </button>
          )}
        </div>
      </Card>

      <h2 style={{ marginTop: 24 }}>Resources</h2>
      {resources.length === 0 ? (
        <EmptyState title="No resources yet">Your admin hasn\u2019t added a resource for this topic yet.</EmptyState>
      ) : (
        <div className="list">
          {resources.map((resource) => {
            const isCompleted = completedResourceIds.has(String(resource.id));
            return (
              <Card key={resource.id}>
                <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
                  <div style={{ flex: 1 }}>
                    <div className="row" style={{ gap: 8 }}>
                      <strong>{resource.title}</strong>
                      {isCompleted && <Badge tone="success">Completed</Badge>}
                    </div>
                    <p className="muted">{resource.type || 'Resource'} &middot; {resource.estimatedMinutes || 10} min</p>
                  </div>
                  <div className="toolbar" style={{ gap: 8 }}>
                    <button
                      type="button"
                      className="button secondary"
                      disabled={isCompleted || busyResourceId === resource.id}
                      onClick={() => handleCompleteResource(resource.id)}
                    >
                      <CheckCircle2 size={16} />
                      {isCompleted ? 'Completed' : busyResourceId === resource.id ? 'Saving\u2026' : 'Mark Complete'}
                    </button>
                    <a className="button secondary" href={resource.url} target="_blank" rel="noreferrer">
                      Open <ExternalLink size={16} />
                    </a>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </PageSection>
  );
}
