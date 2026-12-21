import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { PageSection } from '@shared/components/PageHeader.jsx';
import { ApiErrorState } from '@shared/components/ApiErrorState.jsx';
import { Badge } from '@shared/components/Badge.jsx';
import { Card } from '@shared/components/Card.jsx';
import { EmptyState } from '@shared/components/EmptyState.jsx';
import { ProgressBar } from '@shared/components/ProgressBar.jsx';
import { Skeleton } from '@shared/components/Skeleton.jsx';
import { studentService } from '@shared/services/studentService.js';
import { subjectService } from '@shared/services/subjectService.js';
import { topicService } from '@shared/services/topicService.js';

const formatDate = (value) => value ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : 'Date unavailable';

export function StudentDetailPage() {
  const { studentId } = useParams();
  const [state, setState] = useState({ data: null, error: null });
  const [togglingBlock, setTogglingBlock] = useState(false);
  const [blockError, setBlockError] = useState(null);

  const load = async () => {
    setState({ data: null, error: null });
    try {
      const [student, attempts, subjects, topics] = await Promise.all([
        studentService.getById(studentId),
        studentService.getAttempts(studentId),
        subjectService.getAll(),
        topicService.getAll(),
      ]);
      setState({ data: { student, attempts, subjects, topics }, error: null });
    } catch (error) {
      setState({ data: null, error });
    }
  };

  useEffect(() => { load(); }, [studentId]);

  const groups = useMemo(() => {
    if (!state.data) return [];
    const bySubject = new Map();
    state.data.attempts.forEach((attempt) => bySubject.set(attempt.subjectId, [...(bySubject.get(attempt.subjectId) || []), attempt]));
    return [...bySubject.entries()].map(([id, attempts]) => ({ subject: state.data.subjects.find((item) => item.id === id), attempts }));
  }, [state.data]);

  async function handleToggleBlock() {
    if (!state.data?.student) return;
    setTogglingBlock(true);
    setBlockError(null);
    try {
      const updated = await studentService.setBlocked(state.data.student.id, state.data.student.blocked);
      setState((prev) => ({
        ...prev,
        data: prev.data ? { ...prev.data, student: { ...prev.data.student, blocked: updated.blocked } } : prev.data,
      }));
    } catch (err) {
      setBlockError(err?.message || 'Unable to update student access status.');
    } finally {
      setTogglingBlock(false);
    }
  }

  if (state.error) return <PageSection eyebrow="Students" title="Unable to load student"><ApiErrorState onRetry={load} /><Link className="button secondary" to="/admin/students">Back to Students</Link></PageSection>;
  if (!state.data) return <PageSection eyebrow="Students" title="Loading student..."><Skeleton count={4} /></PageSection>;

  const { student, attempts, topics, subjects } = state.data;
  const enrollments = student.enrollments || [];
  const enrollmentStats = student.enrollmentStats || null;

  return (
    <PageSection
      eyebrow="Students"
      title={student.name}
      actions={(
        <div className="toolbar" style={{ gap: 8 }}>
          {student.blocked && <Badge tone="danger">Blocked</Badge>}
          <button type="button" className="button secondary" disabled={togglingBlock} onClick={handleToggleBlock}>
            {togglingBlock ? 'Updating...' : student.blocked ? 'Unblock Student' : 'Block Student'}
          </button>
        </div>
      )}
    >
      <Link className="profile details-back" to="/admin/students"><ArrowLeft size={16} aria-hidden="true" /> Back to Students</Link>
      {blockError && <p role="alert" className="tag danger" style={{ marginBottom: 12 }}>{blockError}</p>}
      <Card className="attempt-summary">
        <div className="grid details-stats">
          <div><strong>{student.username}</strong><span>Username</span></div>
          <div><strong>{student.id}</strong><span>Student ID</span></div>
          <div><strong>{student.role}</strong><span>Role</span></div>
          <div><strong>{student.attempts}</strong><span>Total attempts</span></div>
          {student.accuracy != null && <div><strong>{student.accuracy}%</strong><span>Average score</span></div>}
          {enrollmentStats && (
            <div><strong>{enrollmentStats.overallLearningProgress ?? 0}%</strong><span>Course completion</span></div>
          )}
        </div>
      </Card>

      <h2>Course Enrollments &amp; Progress</h2>
      {enrollments.length === 0 ? (
        <EmptyState title="No enrollments yet">This student has not enrolled in any subjects yet.</EmptyState>
      ) : (
        <div className="list" style={{ marginBottom: 20 }}>
          {enrollments.map((enrollment) => {
            const subjectName = enrollment.subject?.name || subjects.find((s) => s.id === enrollment.subjectId)?.name || 'Subject';
            return (
              <Card key={enrollment.id}>
                <div className="row" style={{ gap: 12 }}>
                  <div style={{ flex: 1 }}>
                    <div className="row" style={{ gap: 8 }}>
                      <strong>{subjectName}</strong>
                      <Badge tone={enrollment.status === 'COMPLETED' ? 'success' : 'neutral'}>{enrollment.status}</Badge>
                    </div>
                    <p className="muted">
                      {enrollment.completedTopicsCount ?? 0} of {enrollment.totalTopicsCount ?? 0} topics completed ({enrollment.progressPercent ?? 0}%)
                    </p>
                    <ProgressBar percent={enrollment.progressPercent ?? 0} label={`${subjectName} progress`} />
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <h2>Quiz History</h2>
      {attempts.length === 0 ? <EmptyState title="No quiz attempts yet">This student has not completed any quizzes.</EmptyState> : <div className="history-sections">{groups.map(({ subject, attempts: groupAttempts }) => <section className="history-section" key={subject?.id || 'unknown'}><div className="row history-section-heading"><h2>{subject?.name || 'Unknown subject'}</h2><span className="muted">{groupAttempts.length} attempts</span></div><div className="list">{groupAttempts.map((attempt) => { const topic = topics.find((item) => item.id === attempt.topicId); const correct = attempt.questionResults?.filter((item) => item.correct).length ?? 0; return <Card key={attempt.id}><div className="student-row"><div><strong>{attempt.quizType === 'SUBJECT' ? 'Subject Quiz' : topic?.name || 'Topic Quiz'}</strong><p className="muted">{attempt.quizType === 'SUBJECT' ? 'Subject Quiz' : 'Topic Quiz'} · {formatDate(attempt.date)}</p></div><div className="student-stats"><strong>{attempt.score}%</strong><p className="muted">{correct} / {attempt.total} correct</p></div><Link className="button secondary" to={`/admin/students/${encodeURIComponent(student.id)}/attempts/${encodeURIComponent(attempt.id)}`}>View Details</Link></div></Card>; })}</div></section>)}</div>}
    </PageSection>
  );
}
