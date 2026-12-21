import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { PageSection } from '@shared/components/PageHeader.jsx';
import { ApiErrorState } from '@shared/components/ApiErrorState.jsx';
import { Card } from '@shared/components/Card.jsx';
import { Skeleton } from '@shared/components/Skeleton.jsx';
import { studentService } from '@shared/services/studentService.js';
import { subjectService } from '@shared/services/subjectService.js';
import { topicService } from '@shared/services/topicService.js';
import { questionService } from '@shared/services/questionService.js';
import { QuizAnswerReview } from '../../../student/src/components/QuizAnswerReview.jsx';

export function StudentAttemptDetailsPage() {
  const { studentId, attemptId } = useParams();
  const [state, setState] = useState({ data: null, error: null });
  const back = `/admin/students/${encodeURIComponent(studentId)}`;
  const load = async () => {
    setState({ data: null, error: null });
    try {
      const [student, attempt, subjects, topics, questions] = await Promise.all([studentService.getById(studentId), studentService.getAttempt(studentId, attemptId), subjectService.getAll(), topicService.getAll(), questionService.getAll()]);
      setState({ data: { student, attempt, subjects, topics, questions }, error: null });
    } catch (error) { setState({ data: null, error }); }
  };
  useEffect(() => { load(); }, [studentId, attemptId]);
  if (state.error) return <PageSection eyebrow="Students" title="Unable to load quiz attempt"><ApiErrorState onRetry={load} /><Link className="button secondary" to={back}>Back to Student</Link></PageSection>;
  if (!state.data) return <PageSection eyebrow="Students" title="Loading quiz attempt..."><Skeleton count={4} /></PageSection>;
  const { student, attempt, subjects, topics, questions } = state.data;
  const subject = subjects.find((item) => item.id === attempt.subjectId);
  const topic = topics.find((item) => item.id === attempt.topicId);
  const reviews = (attempt.questionResults || []).map((result) => {
    const liveQuestion = questions.find((item) => item.id === result.questionId);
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

    return { result, question };
  });
  const correct = reviews.filter(({ result }) => result.correct).length;
  return <PageSection eyebrow="Students" title="Quiz Attempt Details">
    <Link className="profile details-back" to={back}><ArrowLeft size={16} aria-hidden="true" /> Back to {student.name}</Link>
    <Card className="attempt-summary"><p className="eyebrow">{student.name} · {subject?.name || 'Quiz'}</p><h2>{attempt.quizType === 'SUBJECT' ? 'Subject Quiz' : topic?.name || 'Topic Quiz'}</h2><div className="grid details-stats"><div><strong>{attempt.score}%</strong><span>Score</span></div><div><strong>{correct}</strong><span>Correct</span></div><div><strong>{reviews.length - correct}</strong><span>Incorrect</span></div><div><strong>{attempt.total}</strong><span>Total</span></div></div></Card>
    {attempt.topicScores?.length > 0 && <Card><h2>Topic Performance</h2>{attempt.topicScores.map((score) => <div className="row" key={score.topicId}><span>{topics.find((item) => item.id === score.topicId)?.name || 'Topic'}</span><strong>{score.score}%</strong></div>)}</Card>}
    <Card><QuizAnswerReview reviews={reviews} /></Card>
  </PageSection>;
}
