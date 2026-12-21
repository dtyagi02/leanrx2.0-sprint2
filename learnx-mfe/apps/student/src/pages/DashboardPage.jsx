// Student home: keep the existing learning summary and layer in recent quiz
// activity and learning progress.

import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { PageSection } from '@shared/components/PageHeader.jsx';
import { ApiErrorState } from '@shared/components/ApiErrorState.jsx';
import { Card } from '@shared/components/Card.jsx';
import { StatCard } from '@shared/components/StatCard.jsx';
import { Skeleton } from '@shared/components/Skeleton.jsx';
import { ProgressBar } from '@shared/components/ProgressBar.jsx';
import { useLearnxData } from '../useLearnxData.js';

function timeOfDayGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

function formatDate(date) {
  if (!date) return 'Date unavailable';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(date));
}

function DashboardRecentQuiz({ attempts, subjects, topics }) {
  if (!Array.isArray(attempts) || attempts.length === 0) {
    return (
      <Card>
        <h2>Recent Quiz</h2>
        <p className="muted" style={{ marginTop: 8 }}>You haven't attempted a quiz yet.</p>
        <p className="muted">Start your first quiz to begin building your learning history.</p>
        <Link className="button" to="/student/subjects">Browse Subjects</Link>
      </Card>
    );
  }

  const latestAttempt = attempts.reduce((newest, candidate) => (
    new Date(candidate.date || 0) > new Date(newest.date || 0) ? candidate : newest
  ));
  const subject = subjects.find((candidate) => candidate.id === latestAttempt.subjectId);
  const topic = topics.find((candidate) => candidate.id === latestAttempt.topicId);
  const correct = Array.isArray(latestAttempt.questionResults)
    ? latestAttempt.questionResults.filter((result) => result.correct).length
    : 0;
  const total = latestAttempt.total ?? latestAttempt.questionResults?.length ?? 0;

  return (
    <Card>
      <h2>Recent Quiz</h2>
      <h3>{subject?.name || 'Quiz'}</h3>
      {latestAttempt.quizType === 'TOPIC' && topic ? (
        <p className="muted">{topic.name} · Topic Quiz</p>
      ) : (
        <p className="muted">{latestAttempt.quizType === 'SUBJECT' ? 'Subject Quiz' : 'Topic Quiz'}</p>
      )}
      <strong style={{ fontSize: '2rem', display: 'block', marginTop: 10 }}>{latestAttempt.score}%</strong>
      <p className="muted">{correct} / {total} correct</p>
      <p className="muted">{formatDate(latestAttempt.date)}</p>
      <Link className="button secondary" to={`/student/quiz-history/${encodeURIComponent(latestAttempt.id)}`}>
        View Details <ArrowRight size={17} />
      </Link>
    </Card>
  );
}

function DashboardStudySnapshot({ report }) {
  const topics = Array.isArray(report?.topics) ? report.topics : [];
  const assessedTopics = topics.filter((topic) => topic.score != null).length;
  const remainingTopics = Math.max(topics.length - assessedTopics, 0);

  return (
    <Card>
      <p className="eyebrow">Study snapshot</p>
      <h2>{assessedTopics ? `${assessedTopics} topics assessed` : 'Your learning starts here'}</h2>
      <p className="muted">
        {assessedTopics
          ? `${remainingTopics} ${remainingTopics === 1 ? 'topic is' : 'topics are'} still waiting for your first quiz.`
          : 'Choose a subject and take a quiz to build your first progress snapshot.'}
      </p>
      <Link className="button secondary" to="/student/progress">
        View progress <ArrowRight size={17} />
      </Link>
    </Card>
  );
}

function latestAttemptsBySubject(attempts = []) {
  const latestBySubject = new Map();
  attempts.forEach((attempt) => {
    if (attempt?.subjectId == null) return;
    const subjectKey = String(attempt.subjectId);
    const current = latestBySubject.get(subjectKey);
    if (!current || new Date(attempt.date || 0) > new Date(current.date || 0)) {
      latestBySubject.set(subjectKey, attempt);
    }
  });
  return [...latestBySubject.values()].sort(
    (left, right) => new Date(right.date || 0) - new Date(left.date || 0),
  );
}

function attemptCorrectCount(attempt) {
  if (Array.isArray(attempt.questionResults)) {
    return attempt.questionResults.filter((result) => result.correct).length;
  }
  return null;
}

function scoreIndicator(score) {
  if (score >= 80) return '✓';
  if (score >= 50) return '↗';
  return '⚠';
}

function DashboardLatestQuizResults({ attempts, subjects }) {
  const latestAttempts = latestAttemptsBySubject(attempts);
  const visibleAttempts = latestAttempts.slice(0, 4);

  if (latestAttempts.length === 0) {
    return (
      <Card>
        <p className="eyebrow">Latest quiz results</p>
        <h2>You haven't completed a quiz yet.</h2>
        <p className="muted">Take your first quiz to start tracking your progress.</p>
        <Link className="button secondary" to="/student/subjects">
          Take a quiz <ArrowRight size={17} />
        </Link>
      </Card>
    );
  }

  return (
    <Card className="dashboard-results-card">
      <div className="dashboard-results-header">
        <div>
          <p className="eyebrow">Latest quiz results</p>
          <h2>Recent performance by subject</h2>
        </div>
        <span className="muted">{latestAttempts.length} {latestAttempts.length === 1 ? 'subject' : 'subjects'}</span>
      </div>
      <div className="dashboard-result-list">
        {visibleAttempts.map((attempt) => {
          const subject = subjects.find((candidate) => String(candidate.id) === String(attempt.subjectId));
          const correct = attemptCorrectCount(attempt);
          const total = attempt.total ?? attempt.questionResults?.length ?? 0;
          const score = attempt.score ?? (correct != null && total ? Math.round((correct / total) * 100) : 0);
          const quizType = attempt.quizType === 'SUBJECT' ? 'Subject Quiz' : 'Topic Quiz';

          return (
            <div className="dashboard-result-row" key={attempt.id}>
              <span className="dashboard-result-indicator" aria-label={`${score}% performance`}>
                {scoreIndicator(score)}
              </span>
              <div className="dashboard-result-details">
                <strong>{subject?.name || 'Quiz subject'}</strong>
                <span className="muted">{quizType} · {formatDate(attempt.date)}</span>
              </div>
              <div className="dashboard-result-score">
                <strong>{score}%</strong>
                <span className="muted">{correct == null ? `— / ${total}` : `${correct} / ${total}`}</span>
              </div>
            </div>
          );
        })}
      </div>
      <Link className="button secondary dashboard-results-link" to="/student/quiz-history">
        {latestAttempts.length > visibleAttempts.length ? 'View all results' : 'View quiz history'} <ArrowRight size={17} />
      </Link>
    </Card>
  );
}

function DashboardProgress({ report, analytics }) {
  const topics = Array.isArray(analytics?.mastery?.topics)
    ? analytics.mastery.topics
    : Array.isArray(report?.topics) ? report.topics : [];
  const strong = Array.isArray(analytics?.mastery?.strongTopics)
    ? analytics.mastery.strongTopics
    : Array.isArray(report?.strong) ? report.strong : [];
  const developing = Array.isArray(analytics?.mastery?.developingTopics)
    ? analytics.mastery.developingTopics
    : Array.isArray(report?.developing) ? report.developing : [];
  const weak = Array.isArray(analytics?.mastery?.weakTopics)
    ? analytics.mastery.weakTopics
    : Array.isArray(report?.weak) ? report.weak : [];
  const totalTopics = Math.max(topics.length, 1);
  const mastered = strong.length;
  const needsPractice = weak.length;
  const percent = topics.length > 0 ? Math.round((mastered / totalTopics) * 100) : 0;

  return (
    <Card>
      <h2>Overall Learning Progress</h2>
      <div className="row" style={{ marginBottom: 10 }}>
        <strong>{percent}%</strong>
      </div>
      <ProgressBar percent={percent} label="Overall learning progress" />
      <p className="muted" style={{ marginTop: 12 }}>{mastered} of {totalTopics} topics mastered</p>
      <div className="stack" style={{ marginTop: 16 }}>
        <div className="row"><span>Mastered</span><strong>{mastered}</strong></div>
        <div className="row"><span>Developing</span><strong>{developing.length}</strong></div>
        <div className="row"><span>Needs practice</span><strong>{needsPractice}</strong></div>
      </div>
    </Card>
  );
}

export function DashboardPage() {
  const { data, error, refresh } = useLearnxData();

  if (error) return <PageSection eyebrow="Your learning space" title="Connection problem"><ApiErrorState onRetry={refresh} /></PageSection>;

  if (!data) return <PageSection eyebrow="Your learning space" title="Loading&hellip;"><Skeleton count={3} height={100} /></PageSection>;

  const { report, resources = [], analytics } = data;
  const totalAttempts = analytics?.quizStats?.totalQuizzesAttempted ?? report.attempts.length;
  const hasAttempts = totalAttempts > 0;
  const quizAccuracy = analytics?.quizStats?.averageQuizScore ?? report.accuracy;
  const masteredCount = analytics?.mastery?.strongTopics?.length ?? report.strong.length;
  const weakCount = analytics?.mastery?.weakTopics?.length ?? report.weak.length;

  return (
    <PageSection eyebrow="Your learning space" title={timeOfDayGreeting()}>
      <div className="split">
        <DashboardStudySnapshot report={report} />
        <Card>
          <p className="eyebrow">Quiz accuracy</p>
          <strong style={{ fontSize: '2.5rem' }}>{hasAttempts && quizAccuracy != null ? `${quizAccuracy}%` : '\u2014'}</strong>
          <p className="muted">{hasAttempts ? 'Based on your recorded attempts.' : 'No quiz attempts yet.'}</p>
        </Card>
      </div>

      <div className="split" style={{ marginTop: 20 }}>
        <DashboardRecentQuiz attempts={data.attempts} subjects={data.subjects} topics={data.topics} />
        <DashboardLatestQuizResults attempts={data.attempts} subjects={data.subjects} />
      </div>

      <div style={{ marginTop: 20 }}>
        <DashboardProgress report={report} analytics={analytics} />
      </div>

      <div className="grid" style={{ marginTop: 20 }}>
        <StatCard label="Topics mastered" value={masteredCount} />
        <StatCard label="Needs attention" value={weakCount} />
        <StatCard label="Quizzes attempted" value={totalAttempts} />
        <StatCard label="Resources ready" value={resources.length} />
      </div>
    </PageSection>
  );
}
