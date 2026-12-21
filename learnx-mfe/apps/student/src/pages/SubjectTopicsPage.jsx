// Topics inside one subject, gated by active enrollment and annotated with
// topic completion progress plus mastery level.

import { useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { PageSection } from '@shared/components/PageHeader.jsx';
import { ApiErrorState } from '@shared/components/ApiErrorState.jsx';
import { Card } from '@shared/components/Card.jsx';
import { Badge, toneForLevel } from '@shared/components/Badge.jsx';
import { EmptyState } from '@shared/components/EmptyState.jsx';
import { ProgressBar } from '@shared/components/ProgressBar.jsx';
import { Skeleton } from '@shared/components/Skeleton.jsx';
import { enrollmentService } from '@shared/services/enrollmentService.js';
import { useLearnxData } from '../useLearnxData.js';

export function SubjectTopicsPage() {
  const { subjectId } = useParams();
  const { data, error, refresh, enroll } = useLearnxData();
  const [enrolling, setEnrolling] = useState(false);
  const [enrollError, setEnrollError] = useState(null);

  if (error) return <PageSection eyebrow="Subject" title="Connection problem"><ApiErrorState onRetry={refresh} /></PageSection>;

  if (!data) return <PageSection eyebrow="Subject" title="Loading&hellip;"><Skeleton count={4} /></PageSection>;

  const enrollmentList = Array.isArray(data.enrollments) ? data.enrollments : null;
  const enrollment = enrollmentList
    ? enrollmentList.find((item) => item.subjectId === subjectId)
    : null;
  const subject = data.subjects.find((s) => s.id === subjectId) || enrollment?.subject;
  if (!subject) {
    return (
      <PageSection eyebrow="Subject" title="Subject not found">
        <EmptyState
          title="Subject not found"
          action={<Link className="button" to="/student/subjects">Back to Subjects</Link>}
        >
          This subject may have been removed.
        </EmptyState>
      </PageSection>
    );
  }

  async function handleEnroll() {
    setEnrolling(true);
    setEnrollError(null);
    try {
      if (enroll) {
        await enroll(subjectId);
      } else {
        await enrollmentService.enroll(subjectId);
        await refresh();
      }
    } catch (err) {
      if (err?.status === 409 && !/archived/i.test(err?.message || '')) {
        await refresh();
      } else {
        setEnrollError(err?.message || 'Unable to enroll in this subject.');
      }
    } finally {
      setEnrolling(false);
    }
  }

  if (enrollmentList && !enrollment) {
    return (
      <PageSection eyebrow="Subject Catalog" title={subject.name}>
        <Card>
          <div className="row" style={{ gap: 16 }}>
            {subject.image && <img className="subject-image" src={subject.image} alt="" />}
            <div style={{ flex: 1 }}>
              <div className="row" style={{ gap: 8 }}>
                <strong>{subject.name}</strong>
                {subject.difficulty && <Badge tone="neutral">{subject.difficulty}</Badge>}
              </div>
              <p className="muted" style={{ marginTop: 6 }}>{subject.description}</p>
              <p className="muted">Enroll in this subject to unlock its topics, learning resources, and quizzes.</p>
            </div>
          </div>
          {enrollError && <p role="alert" className="tag danger" style={{ marginTop: 12 }}>{enrollError}</p>}
          <div className="toolbar" style={{ marginTop: 16, gap: 12 }}>
            <button type="button" className="button" disabled={enrolling} onClick={handleEnroll}>
              {enrolling ? 'Enrolling\u2026' : `Enroll in ${subject.name}`}
            </button>
            <Link className="button secondary" to="/student/subjects">Back to Subjects</Link>
          </div>
        </Card>
      </PageSection>
    );
  }

  const topics = data.report.topics.filter((t) => t.subjectId === subjectId);
  const progressByTopic = new Map(
    (data.progress || []).map((entry) => [String(entry.topicId), entry]),
  );

  return (
    <PageSection eyebrow="Enrolled Course" title={subject.name}>
      <Card>
        <div className="row" style={{ gap: 16 }}>
          {subject.image && <img className="subject-image" src={subject.image} alt="" />}
          <div style={{ flex: 1 }}>
            <div className="row" style={{ gap: 8 }}>
              <strong>{subject.name}</strong>
              {subject.isArchived && <Badge tone="warning">Archived</Badge>}
              {enrollment && (
                <Badge tone={enrollment.status === 'COMPLETED' ? 'success' : 'neutral'}>
                  {enrollment.status === 'COMPLETED' ? 'Completed' : enrollment.status === 'IN_PROGRESS' ? 'In Progress' : 'Enrolled'}
                </Badge>
              )}
            </div>
            <p className="muted" style={{ marginTop: 6 }}>{subject.description}</p>
            {enrollment && (
              <div style={{ marginTop: 10 }}>
                <ProgressBar percent={enrollment.progressPercent ?? 0} label={`${subject.name} progress`} />
                <p className="muted" style={{ marginTop: 6 }}>
                  {enrollment.completedTopicsCount ?? 0} of {enrollment.totalTopicsCount ?? topics.length} topics completed ({enrollment.progressPercent ?? 0}%)
                </p>
              </div>
            )}
          </div>
        </div>
        <div className="toolbar" style={{ marginTop: 16, gap: 10 }}>
          <Link className="button" to={`/student/quiz/subject/${subjectId}`}>
            Take Subject Quiz
          </Link>
          <Link className="button secondary" to={`/student/subjects/${subjectId}/discussions`}>
            Course Discussions
          </Link>
        </div>
      </Card>

      <div className="list" style={{ marginTop: 18 }}>
        {topics.map((topic) => {
          const topicProgress = progressByTopic.get(String(topic.id));
          return (
            <Link key={topic.id} to={`/student/topics/${topic.id}`} style={{ textDecoration: 'none', color: 'inherit' }}>
              <Card>
                <div className="row">
                  <div>
                    <strong>{String(topic.order).padStart(2, '0')} {topic.name}</strong>
                    <p className="muted">{topic.description} &middot; {topic.estimatedMinutes || 15} min</p>
                  </div>
                  <div className="toolbar" style={{ gap: 8 }}>
                    {topicProgress?.completed && <Badge tone="success">Completed</Badge>}
                    <Badge tone={toneForLevel(topic.level)}>{topic.level}</Badge>
                  </div>
                </div>
              </Card>
            </Link>
          );
        })}
      </div>
    </PageSection>
  );
}
