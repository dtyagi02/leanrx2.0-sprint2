// The quiz experience for one topic (brief section 17): question counter,
// progress bar, previous/next, a confirmation step, then a result screen
// that feeds the answer straight into the learning-path logic.

import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { PageSection } from '@shared/components/PageHeader.jsx';
import { ApiErrorState } from '@shared/components/ApiErrorState.jsx';
import { Card } from '@shared/components/Card.jsx';
import { Modal } from '@shared/components/Modal.jsx';
import { ProgressBar } from '@shared/components/ProgressBar.jsx';
import { EmptyState } from '@shared/components/EmptyState.jsx';
import { Skeleton } from '@shared/components/Skeleton.jsx';
import { progressService } from '@shared/services/progressService.js';
import { useLearnxData } from '../useLearnxData.js';
import { QuizAnswerReview } from '../components/QuizAnswerReview.jsx';

export const QUIZ_SECONDS_PER_QUESTION = 60;
export const QUIZ_WARNING_SECONDS = 2 * 60;
export const QUIZ_CRITICAL_SECONDS = 30;

function formatTime(seconds) {
  const minutes = Math.floor(seconds / 60).toString().padStart(2, '0');
  const remainingSeconds = (seconds % 60).toString().padStart(2, '0');
  return `${minutes}:${remainingSeconds}`;
}

export function QuizPage() {
  const { topicId, subjectId: routeSubjectId } = useParams();
  const subjectQuiz = routeSubjectId != null;
  const navigate = useNavigate();
  const { data, error, refresh, submitQuizAttempt } = useLearnxData();

  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [result, setResult] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const [remainingTime, setRemainingTime] = useState(null);
  const submissionStartedRef = useRef(false);
  const submitQuizRef = useRef(null);
  const timerIntervalRef = useRef(null);

  const topic = topicId && data ? data.topics.find((t) => t.id === topicId) : null;
  const subjectId = routeSubjectId || topic?.subjectId;
  const questions = !data || subjectId == null ? [] : data.questions.filter((q) => (
    q.subjectId === subjectId && (subjectQuiz || q.topicId === topicId)
  ));

  const quizKey = `${subjectId || ''}:${topicId || ''}:${questions.map((q) => q.id).join(',')}`;

  async function submitQuiz({ automatic = false } = {}) {
    if (submissionStartedRef.current || result) return;
    submissionStartedRef.current = true;
    if (timerIntervalRef.current !== null) {
      window.clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }

    const questionResults = questions.map((question, i) => ({
      questionId: question.id,
      subjectId: question.subjectId,
      topicId: question.topicId,
      selectedAnswer: answers[i] ?? -1,
    }));
    const attempt = {
      subjectId,
      topicId: subjectQuiz ? null : topicId,
      quizType: subjectQuiz ? 'SUBJECT' : 'TOPIC',
      questionResults,
    };

    setSubmitting(true);
    setSubmitError(null);
    if (automatic) setConfirmOpen(false);
    try {
      const savedAttempt = submitQuizAttempt
        ? await submitQuizAttempt(attempt)
        : await progressService.recordAttempt(attempt);
      setResult({
        score: savedAttempt?.score ?? 0,
        attempt: savedAttempt,
        questions,
      });
      if (!submitQuizAttempt) {
        refresh();
      }
    } catch (err) {
      // Keep the modal open and the student's answers intact so a failed
      // submission is recoverable instead of a dead end.
      submissionStartedRef.current = false;
      setSubmitError(`${err.message || 'Your quiz could not be submitted.'} Your answers are still here.`);
      if (automatic) setConfirmOpen(true);
    } finally {
      setSubmitting(false);
    }
  }

  submitQuizRef.current = submitQuiz;

  useEffect(() => {
    if (questions.length === 0 || result) return undefined;

    submissionStartedRef.current = false;
    setRemainingTime(questions.length * QUIZ_SECONDS_PER_QUESTION);
    timerIntervalRef.current = window.setInterval(() => {
      setRemainingTime((current) => Math.max(0, current - 1));
    }, 1000);

    return () => {
      if (timerIntervalRef.current !== null) {
        window.clearInterval(timerIntervalRef.current);
        timerIntervalRef.current = null;
      }
    };
  }, [quizKey, questions.length, result]);

  useEffect(() => {
    if (remainingTime === 0 && questions.length > 0 && !result) {
      submitQuizRef.current?.({ automatic: true });
    }
  }, [remainingTime, questions.length, result]);

  if (error) return <PageSection eyebrow="Quiz" title="Connection problem"><ApiErrorState onRetry={refresh} /></PageSection>;

  if (!data) return <PageSection eyebrow="Quiz" title="Loading&hellip;"><Skeleton count={3} /></PageSection>;

  if (questions.length === 0) {
    if (
      Array.isArray(data.enrollments)
      && routeSubjectId
      && !data.enrollments.some((enrollment) => enrollment.subjectId === routeSubjectId)
    ) {
      return (
        <EmptyState
          title="Enrollment required"
          action={(
            <Link className="button" to={`/student/subjects/${encodeURIComponent(routeSubjectId)}`}>
              Go to Subject
            </Link>
          )}
        >
          Enroll in this subject before starting its quiz.
        </EmptyState>
      );
    }

    return (
      <EmptyState title="No questions available">
        Ask an admin to add questions for {topic?.name || 'this subject'} before starting a quiz.
      </EmptyState>
    );
  }

  if (result) return <QuizResult result={result} onDone={() => navigate('/student')} />;

  const question = questions[index];
  const timerTone = remainingTime !== null && remainingTime <= QUIZ_CRITICAL_SECONDS
    ? 'danger'
    : remainingTime !== null && remainingTime <= QUIZ_WARNING_SECONDS ? 'warning' : '';

  return (
    <PageSection eyebrow={subjectQuiz ? 'Subject quiz' : topic?.name || 'Quiz'} title={`Question ${index + 1} of ${questions.length}`}>
      <div className="quiz">
        <div className="toolbar" style={{ justifyContent: 'flex-end', marginBottom: 10 }}>
          <span className={`tag ${timerTone}`} role="timer" aria-label={`Time remaining ${formatTime(remainingTime ?? questions.length * QUIZ_SECONDS_PER_QUESTION)}`}>
            Time: {formatTime(remainingTime ?? questions.length * QUIZ_SECONDS_PER_QUESTION)}
          </span>
        </div>
        <ProgressBar percent={((index + 1) / questions.length) * 100} label={`${index + 1} of ${questions.length} questions`} />
        <Card key={question.id} className="quiz-question-card">
          <h2>{question.question}</h2>
          <div className="quiz-options" role="radiogroup" aria-label="Answer choices">
            {(question.options || []).map((option, i) => (
              <button
                key={option}
                role="radio"
                aria-checked={answers[index] === i}
                disabled={submitting}
                className={`quiz-option ${answers[index] === i ? 'selected' : ''}`}
                onClick={() => setAnswers((prev) => { const next = [...prev]; next[index] = i; return next; })}
              >
                {String.fromCharCode(65 + i)}. {option}
              </button>
            ))}
          </div>
          <div className="quiz-actions">
            <button className="button secondary" disabled={submitting || index === 0} onClick={() => setIndex(index - 1)}>Previous</button>
            {index === questions.length - 1 ? (
              <button className="button" disabled={submitting} onClick={() => setConfirmOpen(true)}>Submit quiz</button>
            ) : (
              <button className="button" disabled={submitting} onClick={() => setIndex(index + 1)}>Next</button>
            )}
          </div>
        </Card>
      </div>

      {confirmOpen && (
        <Modal titleId="submit-quiz-title" title="Submit your quiz?" onClose={() => setConfirmOpen(false)}>
          <p>Unanswered questions will be marked incorrect. You can still return to review your answers first.</p>
          {submitError && <p role="alert" className="tag danger" style={{ marginBottom: 12 }}>{submitError}</p>}
          <div className="toolbar">
            <button className="button" onClick={submitQuiz} disabled={submitting}>
              {submitting ? 'Submitting\u2026' : 'Submit and view results'}
            </button>
            <button className="button secondary" onClick={() => setConfirmOpen(false)} disabled={submitting}>Continue reviewing</button>
          </div>
        </Modal>
      )}
    </PageSection>
  );
}

function QuizResult({ result, onDone }) {
  const { score, attempt, questions } = result;
  const serverResults = attempt?.questionResults || [];
  const headline = score >= 80 ? 'Strong work \u2014 keep building.' : score >= 60 ? 'A good foundation \u2014 targeted practice will help.' : 'Let\u2019s strengthen the fundamentals.';

  const reviews = questions.map((question, index) => {
    const graded = serverResults.find((entry) => String(entry.questionId) === String(question.id))
      || serverResults[index]
      || {};
    return {
      question,
      result: graded,
    };
  });

  return (
    <PageSection eyebrow="Quiz complete" title={`${score}%`}>
      <Card>
        <h2>{headline}</h2>
        <p className="notice">Your progress and next recommendation have been updated from your graded submission.</p>

        <QuizAnswerReview reviews={reviews} />

        <button className="button" onClick={onDone}>Return to dashboard</button>
      </Card>
    </PageSection>
  );
}
