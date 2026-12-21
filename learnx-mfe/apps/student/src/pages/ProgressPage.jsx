// Personal report (brief section 18): overall stats, topic-by-topic
// performance, and one clear primary recommendation - not fifty of them.

import { PageSection } from '@shared/components/PageHeader.jsx';
import { ApiErrorState } from '@shared/components/ApiErrorState.jsx';
import { Card } from '@shared/components/Card.jsx';
import { StatCard } from '@shared/components/StatCard.jsx';
import { Skeleton } from '@shared/components/Skeleton.jsx';
import { useLearnxData } from '../useLearnxData.js';

export function ProgressPage() {
  const { data, error, refresh } = useLearnxData();
  if (error) return <PageSection eyebrow="Personal report" title="Connection problem"><ApiErrorState onRetry={refresh} /></PageSection>;
  if (!data) return <PageSection eyebrow="Personal report" title="Loading&hellip;"><Skeleton count={3} /></PageSection>;

  const { report, attempts = [], enrollments = [], analytics } = data;
  const totalAttempts = analytics?.quizStats?.totalQuizzesAttempted ?? report.attempts.length;
  const hasAttempts = totalAttempts > 0;
  const accuracy = analytics?.quizStats?.averageQuizScore ?? report.accuracy;
  const masteredTopics = analytics?.mastery?.strongTopics?.length ?? report.strong.length;
  const attemptedSubjectIds = new Set(
    attempts
      .map((attempt) => attempt.subjectId)
      .filter((subjectId) => subjectId != null)
      .map(String),
  );
  const enrollmentMap = new Map(
    enrollments.map((enrollment) => [String(enrollment.subjectId), enrollment]),
  );
  const activeSubjects = report.subjects.filter((subject) => (
    subject.assessedTopics > 0
    || attemptedSubjectIds.has(String(subject.id))
    || enrollmentMap.has(String(subject.id))
  ));

  return (
    <PageSection eyebrow="Personal report" title="Progress you can act on">
      <div className="grid">
        <StatCard label="Overall accuracy" value={hasAttempts && accuracy != null ? `${accuracy}%` : '\u2014'} />
        <StatCard label="Topics mastered" value={masteredTopics} />
        <StatCard label="Quizzes attempted" value={totalAttempts} />
        <StatCard
          label={analytics?.enrollmentStats ? 'Course completion' : 'Subject mastered'}
          value={analytics?.enrollmentStats
            ? `${analytics.enrollmentStats.overallLearningProgress ?? 0}%`
            : report.subjectMastered ? 'Yes' : 'Not yet'}
        />
      </div>

      <div>
        <Card>
          <h2>Subject and topic performance</h2>
          {activeSubjects.length === 0 ? (
            <p className="muted">Enroll in a subject or complete a quiz to see progress here.</p>
          ) : activeSubjects.map((subject) => {
            const enrollment = enrollmentMap.get(String(subject.id));
            return (
              <div key={subject.id} style={{ marginBottom: 18 }}>
                <div className="row">
                  <strong>{subject.name}</strong>
                  <strong>{subject.accuracy == null ? 'Not assessed' : `${subject.accuracy}%`}</strong>
                </div>
                <p className="muted" style={{ margin: '6px 0 0' }}>
                  {subject.accuracy == null ? 'No questions assessed yet.' : 'Accuracy on assessed questions'}
                  {' '}· {subject.assessedTopics}/{subject.topicCount} topics assessed
                  {enrollment ? ` · Course ${enrollment.progressPercent ?? 0}% complete` : ''}
                  {' '}· {subject.mastered ? 'Subject mastered' : 'Subject not mastered'}
                </p>
                <div style={{ paddingLeft: 12 }}>
                  {subject.topics.map((topic) => (
                    <div className="row" key={topic.id}>
                      <span>{topic.name}</span>
                      <strong>{topic.score == null ? 'Not assessed' : `${topic.score}%`}</strong>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </Card>
      </div>
    </PageSection>
  );
}
