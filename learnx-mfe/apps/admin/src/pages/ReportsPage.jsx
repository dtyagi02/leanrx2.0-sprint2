import { useEffect, useState } from 'react';
import { PageSection } from '@shared/components/PageHeader.jsx';
import { ApiErrorState } from '@shared/components/ApiErrorState.jsx';
import { Badge } from '@shared/components/Badge.jsx';
import { Card } from '@shared/components/Card.jsx';
import { EmptyState } from '@shared/components/EmptyState.jsx';
import { Skeleton } from '@shared/components/Skeleton.jsx';
import { StatCard } from '@shared/components/StatCard.jsx';
import { studentService } from '@shared/services/studentService.js';

export function ReportsPage() {
  const [reports, setReports] = useState(null);
  const [error, setError] = useState(null);

  async function load() {
    setError(null);
    try {
      setReports(await studentService.getReports());
    } catch (err) {
      setError(err);
    }
  }

  useEffect(() => { load(); }, []);

  if (error) {
    return (
      <PageSection eyebrow="Insight" title="Reports">
        <ApiErrorState onRetry={load} />
      </PageSection>
    );
  }

  if (!reports) {
    return (
      <PageSection eyebrow="Insight" title="Reports">
        <Skeleton count={4} height={96} />
      </PageSection>
    );
  }

  const summary = reports.summary || {};
  const subjects = reports.subjects || [];
  const topics = reports.topics || [];
  const subjectNameMap = new Map(subjects.map((subject) => [String(subject.subjectId), subject.name]));

  const hasActivity = (summary.totalAttempts || 0) > 0 || (summary.totalEnrollments || 0) > 0;

  return (
    <PageSection eyebrow="Insight" title="Reports">
      <div className="grid">
        <StatCard label="Total students" value={summary.totalStudents ?? 0} />
        <StatCard label="Active learners" value={summary.activeStudents ?? 0} />
        <StatCard label="Enrollments" value={summary.totalEnrollments ?? 0} />
        <StatCard label="Completed courses" value={summary.completedEnrollments ?? 0} />
        <StatCard label="Quiz attempts" value={summary.totalAttempts ?? 0} />
        <StatCard
          label="Average quiz score"
          value={summary.averageAccuracy == null ? '\u2014' : `${summary.averageAccuracy}%`}
        />
      </div>

      {!hasActivity ? (
        <EmptyState title="No learning activity yet">
          Subject enrollments, topic mastery weaknesses, and quiz averages will populate here once students start learning.
        </EmptyState>
      ) : (
        <>
          <Card>
            <h2>Subject Enrollment &amp; Performance</h2>
            {subjects.length === 0 ? (
              <p className="muted">No subjects published yet.</p>
            ) : (
              <div className="list">
                {subjects.map((subject) => (
                  <div className="row" key={subject.subjectId}>
                    <div>
                      <strong>{subject.name}</strong>
                      {subject.difficulty && <span className="muted"> · {subject.difficulty}</span>}
                      <p className="muted">
                        {subject.enrolledCount} enrolled · {subject.completedCount} completed · {subject.attemptCount} quiz {subject.attemptCount === 1 ? 'attempt' : 'attempts'}
                      </p>
                    </div>
                    <Badge tone={subject.averageScore == null ? 'neutral' : subject.averageScore >= 80 ? 'success' : subject.averageScore >= 60 ? 'warning' : 'danger'}>
                      {subject.averageScore == null ? 'No scores' : `${subject.averageScore}% avg`}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card style={{ marginTop: 20 }}>
            <h2>Topic Performance &amp; Weaknesses</h2>
            {topics.length === 0 ? (
              <p className="muted">No topic analytics recorded yet.</p>
            ) : (
              <div className="list">
                {topics.map((topic) => (
                  <div className="row" key={topic.topicId}>
                    <div>
                      <strong>{topic.name}</strong>
                      <p className="muted">
                        {subjectNameMap.get(String(topic.subjectId)) || 'Subject'}
                        {' '}· {topic.attemptCount} {topic.attemptCount === 1 ? 'assessment' : 'assessments'}
                        {topic.needsAttentionCount > 0 ? ` · ${topic.needsAttentionCount} below 60%` : ''}
                      </p>
                    </div>
                    <Badge tone={topic.averageScore == null ? 'neutral' : topic.averageScore >= 80 ? 'success' : topic.averageScore >= 60 ? 'warning' : 'danger'}>
                      {topic.averageScore == null ? 'Not assessed' : `${topic.averageScore}% avg`}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </>
      )}
    </PageSection>
  );
}
