import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { PageSection } from '@shared/components/PageHeader.jsx';
import { ApiErrorState } from '@shared/components/ApiErrorState.jsx';
import { EmptyState } from '@shared/components/EmptyState.jsx';
import { Skeleton } from '@shared/components/Skeleton.jsx';
import { useLearnxData } from '../useLearnxData.js';

const DESKTOP_VISIBLE_CARDS = 3;
const TABLET_VISIBLE_CARDS = 2;
const MOBILE_VISIBLE_CARDS = 1;

function visibleCardCount() {
  if (typeof window === 'undefined' || window.innerWidth <= 520) return MOBILE_VISIBLE_CARDS;
  if (window.innerWidth <= 860) return TABLET_VISIBLE_CARDS;
  return DESKTOP_VISIBLE_CARDS;
}

function formatDate(date) {
  if (!date) return 'Date unavailable';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(date));
}

function QuizAttemptCard({ attempt, subject, topic, onOpen }) {
  const title = attempt.quizType === 'SUBJECT' ? subject.name : topic?.name || 'Topic quiz';
  const type = attempt.quizType === 'SUBJECT' ? 'Subject Quiz' : 'Topic Quiz';
  const correct = attempt.questionResults?.filter((result) => result.correct).length ?? 0;

  return (
    <button type="button" className="attempt-card" onClick={() => onOpen(attempt.id)}>
      <span className="attempt-card-title">{title}</span>
      <span className="muted">{type}</span>
      <strong className="attempt-card-score">{attempt.score}%</strong>
      <span>{correct} / {attempt.total}</span>
      <span className="muted">{formatDate(attempt.date)}</span>
      <span className="attempt-card-link">View Details <ArrowRight size={15} aria-hidden="true" /></span>
    </button>
  );
}

function QuizHistorySection({ subject, attempts, topics }) {
  const navigate = useNavigate();
  const [offset, setOffset] = useState(0);
  const [visibleCount, setVisibleCount] = useState(visibleCardCount);
  const maxOffset = Math.max(0, attempts.length - visibleCount);

  useEffect(() => {
    const updateVisibleCount = () => setVisibleCount(visibleCardCount());
    window.addEventListener('resize', updateVisibleCount);
    return () => window.removeEventListener('resize', updateVisibleCount);
  }, []);

  useEffect(() => {
    setOffset((current) => Math.min(current, Math.max(0, attempts.length - visibleCount)));
  }, [attempts.length, visibleCount]);

  return (
    <section className="history-section" aria-labelledby={`history-${subject.id}`}>
      <div className="row history-section-heading">
        <h2 id={`history-${subject.id}`}>{subject.name}</h2>
        <span className="muted">{attempts.length} {attempts.length === 1 ? 'attempt' : 'attempts'}</span>
      </div>
      <div className="history-carousel">
        {attempts.length > visibleCount && (
          <button type="button" className="profile carousel-button" aria-label={`Previous ${subject.name} attempts`} disabled={offset === 0} onClick={() => setOffset((current) => Math.max(0, current - 1))}>
            <ChevronLeft size={20} aria-hidden="true" />
          </button>
        )}
        <div className="history-track">
          {attempts.slice(offset, offset + visibleCount).map((attempt) => (
            <QuizAttemptCard
              key={attempt.id}
              attempt={attempt}
              subject={subject}
              topic={topics.find((candidate) => candidate.id === attempt.topicId)}
              onOpen={(attemptId) => navigate(`/student/quiz-history/${encodeURIComponent(attemptId)}`)}
            />
          ))}
        </div>
        {attempts.length > visibleCount && (
          <button type="button" className="profile carousel-button" aria-label={`Next ${subject.name} attempts`} disabled={offset >= maxOffset} onClick={() => setOffset((current) => Math.min(maxOffset, current + 1))}>
            <ChevronRight size={20} aria-hidden="true" />
          </button>
        )}
      </div>
    </section>
  );
}

export function QuizHistoryPage() {
  const { data, error, refresh } = useLearnxData();

  const grouped = useMemo(() => {
    if (!data) return [];
    const attemptsBySubject = new Map();
    data.attempts.forEach((attempt) => {
      if (!attempt.subjectId) return;
      const subjectAttempts = attemptsBySubject.get(attempt.subjectId) || [];
      subjectAttempts.push(attempt);
      attemptsBySubject.set(attempt.subjectId, subjectAttempts);
    });
    return data.subjects
      .map((subject) => ({
        subject,
        attempts: (attemptsBySubject.get(subject.id) || []).slice().sort((left, right) => new Date(right.date || 0) - new Date(left.date || 0)),
      }))
      .filter(({ attempts }) => attempts.length > 0);
  }, [data]);

  if (error) return <PageSection eyebrow="Learning record" title="Quiz History"><ApiErrorState onRetry={refresh} /></PageSection>;
  if (!data) return <PageSection eyebrow="Learning record" title="Quiz History"><Skeleton count={3} /></PageSection>;

  return (
    <PageSection eyebrow="Learning record" title="Quiz History">
      <p className="muted history-intro">Review your previous quiz attempts and track your performance over time.</p>
      {grouped.length === 0 ? (
        <EmptyState title="No quiz attempts yet">
          You haven't attempted any quizzes yet. Start a quiz to see your attempts here.
          <Link className="button" to="/student/subjects">Browse Subjects</Link>
        </EmptyState>
      ) : (
        <div className="history-sections">
          {grouped.map(({ subject, attempts }) => (
            <QuizHistorySection key={subject.id} subject={subject} attempts={attempts} topics={data.topics} />
          ))}
        </div>
      )}
    </PageSection>
  );
}
