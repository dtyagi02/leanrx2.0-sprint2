import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, Check, Circle, ExternalLink, RotateCcw, Target } from 'lucide-react';
import { PageSection } from '@shared/components/PageHeader.jsx';
import { ApiErrorState } from '@shared/components/ApiErrorState.jsx';
import { Skeleton } from '@shared/components/Skeleton.jsx';
import { useLearnxData } from '../useLearnxData.js';
import { MASTERY_THRESHOLDS } from '@shared/services/learningPathService.js';
import './learningPath.css';

function statusForTopic(topic, isFocus = false) {
  if (isFocus) return { label: 'Current focus', icon: <Target size={16} aria-hidden="true" />, className: 'focus' };
  if (topic.level === 'Strong') return { label: 'Mastered', icon: <Check size={16} aria-hidden="true" />, className: 'mastered' };
  if (topic.level === 'Needs attention') return { label: 'Needs attention', icon: <AlertTriangle size={16} aria-hidden="true" />, className: 'attention' };
  if (topic.level === 'Developing') return { label: 'Developing', icon: <Circle size={16} aria-hidden="true" />, className: 'developing' };
  return { label: 'Not started', icon: <Circle size={16} aria-hidden="true" />, className: 'not-started' };
}

function focusExplanation(topic) {
  if (topic.isReviewDue) return 'A quick review will help you keep this topic strong.';
  if (topic.prerequisiteGaps?.length > 0) {
    return `Strengthen ${topic.prerequisiteGaps[0].name} before continuing here.`;
  }
  if (topic.score == null) return 'This topic has not been assessed yet.';
  if (topic.score < MASTERY_THRESHOLDS.developing) return 'This is currently your largest knowledge gap.';
  if (topic.score >= MASTERY_THRESHOLDS.strong - 10) return "You're close to mastery. A little more practice should get you there.";
  return `Your mastery is currently ${topic.score}%, so this topic needs attention.`;
}

function focusAction(topic) {
  if (topic.prerequisiteGaps?.length > 0) {
    const prerequisite = topic.prerequisiteGaps[0];
    return { label: `Review ${prerequisite.name}`, href: `/student/topics/${prerequisite.id}`, kind: 'review' };
  }
  if (topic.score == null || topic.score < MASTERY_THRESHOLDS.developing) {
    return { label: 'Continue Learning', href: `/student/topics/${topic.id}`, kind: 'learn' };
  }
  if (topic.isReviewDue || topic.score < MASTERY_THRESHOLDS.strong) {
    return { label: 'Practice Topic', href: `/student/quiz/${topic.id}`, kind: 'practice' };
  }
  return { label: 'Take Quiz', href: `/student/quiz/${topic.id}`, kind: 'quiz' };
}

function TopicStatus({ topic, isFocus }) {
  const status = statusForTopic(topic, isFocus);
  return (
    <span className={`learning-path-status ${status.className}`}>
      {status.icon}
      {status.label}
    </span>
  );
}

function getAttemptSubjectId(attempt, topics = []) {
  if (attempt?.subjectId != null) return String(attempt.subjectId);
  const topicIds = new Set((attempt?.topicScores || []).map((score) => String(score.topicId)));
  const topic = topics.find((candidate) => topicIds.has(String(candidate.id)) || String(candidate.id) === String(attempt?.topicId));
  return topic?.subjectId == null ? null : String(topic.subjectId);
}

function getMostRecentAttemptSubjectId(attempts = [], topics = []) {
  const subjectAttempts = (attempts || [])
    .map((attempt) => ({ attempt, subjectId: getAttemptSubjectId(attempt, topics) }))
    .filter(({ subjectId }) => subjectId);
  if (subjectAttempts.length === 0) return null;
  const latest = subjectAttempts.slice().sort((left, right) => {
    const leftTime = new Date(left.attempt.date || 0).getTime();
    const rightTime = new Date(right.attempt.date || 0).getTime();
    return rightTime - leftTime;
  })[0];
  return latest?.subjectId || null;
}

function subjectHasAttempts(subjectId, attempts = [], topics = []) {
  return attempts.some((attempt) => getAttemptSubjectId(attempt, topics) === String(subjectId));
}

export function SimpleLearningPathPage() {
  const { data, error, refresh } = useLearnxData();
  const [selectedSubjectId, setSelectedSubjectId] = useState('');

  useEffect(() => {
    if (!data || selectedSubjectId) return;
    const latestSubjectId = getMostRecentAttemptSubjectId(data.attempts || [], data.topics || []);
    setSelectedSubjectId(latestSubjectId || String(data.subjects?.[0]?.id || ''));
  }, [data, selectedSubjectId]);

  if (error) {
    return <PageSection eyebrow="Learning Path" title="Connection problem"><ApiErrorState onRetry={refresh} /></PageSection>;
  }

  if (!data) {
    return <PageSection eyebrow="Learning Path" title="Loading pathway&hellip;"><Skeleton count={3} height={100} /></PageSection>;
  }

  const { report, subjects = [], topics = [], attempts = [] } = data;
  const latestAttemptSubjectId = getMostRecentAttemptSubjectId(attempts, topics);
  const activeSubjectId = selectedSubjectId || latestAttemptSubjectId || String(subjects[0]?.id || '');
  const activeSubject = subjects.find((subject) => String(subject.id) === activeSubjectId) || subjects[0] || null;
  const hasSubjectAttempts = subjectHasAttempts(activeSubjectId, attempts, topics);
  const subjectTopics = (report.topics || topics)
    .filter((topic) => !activeSubjectId || String(topic.subjectId) === activeSubjectId)
    .sort((left, right) => (Number(left.order) || 0) - (Number(right.order) || 0));
  const focusTopic = hasSubjectAttempts
    ? subjectTopics
      .filter((topic) => topic.level !== 'Strong' || topic.isReviewDue)
      .sort((left, right) => (right.priorityScore ?? 0) - (left.priorityScore ?? 0))[0]
      || subjectTopics[subjectTopics.length - 1]
      || null
    : subjectTopics[0] || null;
  const masteredCount = subjectTopics.filter((topic) => topic.level === 'Strong').length;
  const progress = subjectTopics.length ? Math.round((masteredCount / subjectTopics.length) * 100) : 0;
  const allMastered = subjectTopics.length > 0 && masteredCount === subjectTopics.length;
  const ahead = focusTopic && subjectTopics.some((topic) => Number(topic.order) > Number(focusTopic.order) && topic.level === 'Strong');

  if (!hasSubjectAttempts) {
    const firstTopic = subjectTopics[0] || topics.find((topic) => String(topic.subjectId) === activeSubjectId);
    return (
      <PageSection eyebrow="Learning Path" title={activeSubject?.name || 'Your learning path'}>
        {subjects.length > 1 && (
          <div className="learning-path-subjects" aria-label="Choose a subject">
            {subjects.map((subject) => (
              <button
                type="button"
                className={String(subject.id) === activeSubjectId ? 'active' : ''}
                key={subject.id}
                onClick={() => setSelectedSubjectId(String(subject.id))}
              >
                {subject.name}
              </button>
            ))}
          </div>
        )}
        <div className="learning-path-empty">
          <p className="eyebrow">SUGGESTED PATH</p>
          <h2>Start with {firstTopic?.name || 'the first topic'}.</h2>
          <p className="muted">You haven't attempted a quiz for this subject yet. Begin with the first topic in its learning order.</p>
          {firstTopic && <Link className="button" to={`/student/topics/${firstTopic.id}`}>Start This Path <ArrowRight size={16} /></Link>}
        </div>
      </PageSection>
    );
  }

  return (
    <PageSection eyebrow="Learning Path" title={activeSubject?.name || 'Your learning path'}>
      {subjects.length > 1 && (
        <div className="learning-path-subjects" aria-label="Choose a subject">
          {subjects.map((subject) => (
            <button
              type="button"
              className={String(subject.id) === activeSubjectId ? 'active' : ''}
              key={subject.id}
              onClick={() => setSelectedSubjectId(String(subject.id))}
            >
              {subject.name}
            </button>
          ))}
        </div>
      )}
      <div className="learning-path-simple">
        <section className="learning-path-progress" aria-label="Your progress">
          <div>
            <p className="eyebrow">YOUR PROGRESS</p>
            <strong>{progress}%</strong>
            <span>{masteredCount} / {subjectTopics.length} topics mastered</span>
          </div>
          <div className="learning-progress-track" role="progressbar" aria-valuenow={progress} aria-valuemin="0" aria-valuemax="100" aria-label="Topics mastered">
            <span style={{ width: `${progress}%` }} />
          </div>
        </section>

        <section className="learning-path-route" aria-labelledby="your-path-heading">
          <div className="learning-path-section-heading"><p className="eyebrow">YOUR PATH</p><span>{subjectTopics.length} topics</span></div>
          <div className="learning-path-route-list" role="list">
            {subjectTopics.map((topic, index) => (
              <div className="learning-path-route-item" key={topic.id} role="listitem">
                <div className={`learning-path-node ${statusForTopic(topic, focusTopic?.id === topic.id).className}`}>
                  {statusForTopic(topic, focusTopic?.id === topic.id).icon}
                </div>
                <div className="learning-path-route-copy">
                  <strong>{topic.name}</strong>
                  <TopicStatus topic={topic} isFocus={focusTopic?.id === topic.id} />
                </div>
                {index < subjectTopics.length - 1 && <span className="learning-path-connector" aria-hidden="true" />}
              </div>
            ))}
          </div>
          {ahead && <p className="learning-path-ahead">You're ahead of the path. Keep moving from your current focus.</p>}
        </section>

        {allMastered ? (
          <section className="learning-path-focus complete" aria-label="Learning path complete">
            <p className="eyebrow">ALL CAUGHT UP</p>
            <h2>You've demonstrated mastery across this path.</h2>
            <Link className="button" to={`/student/subjects/${activeSubjectId}`}>Review Topics <ArrowRight size={16} /></Link>
          </section>
        ) : focusTopic ? (
          <section className="learning-path-focus" aria-label="Current focus">
            <p className="eyebrow">CURRENT FOCUS</p>
            <h2>{focusTopic.name}</h2>
            <div className="learning-focus-mastery">
              <strong>{focusTopic.score == null ? 'Not assessed' : `${focusTopic.score}% mastery`}</strong>
              {focusTopic.score != null && <div className="learning-progress-track"><span style={{ width: `${focusTopic.score}%` }} /></div>}
            </div>
            <p>{focusExplanation(focusTopic)}</p>
            <div className="learning-path-next-step"><span>NEXT STEP</span><strong>{focusAction(focusTopic).label}</strong></div>
            <div className="learning-path-actions">
              <Link className="button secondary" to={`/student/topics/${focusTopic.id}`}>
                View Resources <ExternalLink size={16} />
              </Link>
              <Link className="button" to={focusAction(focusTopic).href}>
                {focusAction(focusTopic).label} <ArrowRight size={16} />
              </Link>
            </div>
          </section>
        ) : null}

        <section className="learning-path-other" aria-labelledby="other-topics-heading">
          <div className="learning-path-section-heading"><p className="eyebrow" id="other-topics-heading">OTHER TOPICS</p></div>
          {subjectTopics.filter((topic) => topic.id !== focusTopic?.id).map((topic) => (
            <div className="learning-path-topic-row" key={topic.id}>
              <span>{topic.name}</span>
              <span>{topic.score == null ? 'Not assessed' : `${topic.score}%`}</span>
              <TopicStatus topic={topic} isFocus={false} />
            </div>
          ))}
        </section>
      </div>
    </PageSection>
  );
}
