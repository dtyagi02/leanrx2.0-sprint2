import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { PageSection } from '@shared/components/PageHeader.jsx';
import { ApiErrorState } from '@shared/components/ApiErrorState.jsx';
import { Card } from '@shared/components/Card.jsx';
import { EmptyState } from '@shared/components/EmptyState.jsx';
import { Skeleton } from '@shared/components/Skeleton.jsx';
import { useLearnxData } from '../useLearnxData.js';
import { QuizAnswerReview } from '../components/QuizAnswerReview.jsx';

function formatDate(date) {
  if (!date) return 'Date unavailable';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(date));
}

export function QuizAttemptDetailsPage() {
  const { attemptId } = useParams();
  const navigate = useNavigate();
  const { data, error, refresh } = useLearnxData();
  const [retakeError, setRetakeError] = useState(null);

  if (error) {
    return (
      <PageSection eyebrow="Quiz History" title="Unable to load quiz attempt">
        <ApiErrorState onRetry={refresh} />
        <Link className="button secondary" to="/student/quiz-history">Back to Quiz History</Link>
      </PageSection>
    );
  }
  if (!data) return <PageSection eyebrow="Quiz History" title="Loading quiz attempt..."><Skeleton count={4} /></PageSection>;

  const attempt = data.attempts.find((candidate) => candidate.id === attemptId);
  if (!attempt) {
    return (
      <PageSection eyebrow="Quiz History" title="Quiz attempt not found">
        <EmptyState title="Quiz attempt not found">
          This quiz attempt is unavailable or does not belong to the current student.
          <Link className="button" to="/student/quiz-history">Back to Quiz History</Link>
        </EmptyState>
      </PageSection>
    );
  }

  const subject = data.subjects.find((candidate) => candidate.id === attempt.subjectId);
  const topic = data.topics.find((candidate) => candidate.id === attempt.topicId);
  const retakeTarget = attempt.quizType === 'SUBJECT'
    ? `/student/quiz/subject/${encodeURIComponent(attempt.subjectId)}`
    : `/student/quiz/${encodeURIComponent(attempt.topicId)}`;

  const reviews = (attempt.questionResults || []).map((result) => {
    const liveQuestion = data.questions.find((candidate) => candidate.id === result.questionId);
    const hasSnapshot = typeof result.question === 'string' && Array.isArray(result.options) && result.options.length > 0;
    const question = hasSnapshot
      ? {
          ...(liveQuestion || {}),
          id: result.questionId,
          question: result.question,
          options: result.options,
        }
      : liveQuestion || {
          id: result.questionId,
          question: `Question ${result.questionId} (historical content unavailable)`,
          options: [],
        };

    return {
      question,
      result,
    };
  });
  const correct = reviews.filter(({ result }) => result.correct).length;
  const incorrect = reviews.length - correct;

  const handleRetake = () => {
    if (!attempt.subjectId || (attempt.quizType !== 'SUBJECT' && !attempt.topicId)) {
      setRetakeError('This quiz cannot be retaken because its subject or topic identity is missing.');
      return;
    }
    setRetakeError(null);
    navigate(retakeTarget);
  };

  return (
    <PageSection eyebrow="Quiz History" title="Quiz Attempt Details">
      <Link className="profile details-back" to="/student/quiz-history"><ArrowLeft size={16} aria-hidden="true" />Back to Quiz History</Link>
      <Card className="attempt-summary">
        <p className="eyebrow">{subject?.name || 'Quiz'}</p>
        <h2>{attempt.quizType === 'SUBJECT' ? 'Subject Quiz' : topic?.name || 'Topic Quiz'}</h2>
        <p className="muted">{attempt.quizType === 'SUBJECT' ? 'Subject Quiz' : 'Topic Quiz'} · Completed {formatDate(attempt.date)}</p>
        <div className="grid details-stats">
          <div><strong>{attempt.score}%</strong><span>Score</span></div>
          <div><strong>{correct}</strong><span>Correct</span></div>
          <div><strong>{incorrect}</strong><span>Incorrect</span></div>
          <div><strong>{attempt.total}</strong><span>Total Questions</span></div>
        </div>

        <div className="toolbar" style={{ justifyContent: 'flex-start', marginTop: 16, gap: 12 }}>
          <button type="button" className="button" onClick={handleRetake}>Retake Quiz</button>
          {/* <Link className="button secondary" to="/student/quiz-history">Back to Quiz History</Link> */}
        </div>
        {retakeError && <p role="alert" className="tag danger" style={{ marginTop: 12 }}>{retakeError}</p>}
      </Card>

      {attempt.topicScores?.length > 0 && (
        <Card>
          <h2>Topic Performance</h2>
          <div className="topic-performance">
            {attempt.topicScores.map((score) => {
              const scoreTopic = data.topics.find((candidate) => candidate.id === score.topicId);
              return <div className="row" key={score.topicId}><span>{scoreTopic?.name || 'Topic'}</span><strong>{score.score}%</strong></div>;
            })}
          </div>
        </Card>
      )}

      <Card>
        <QuizAnswerReview reviews={reviews} />
      </Card>
    </PageSection>
  );
}