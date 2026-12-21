// Read-only roster of every registered student and their quiz performance.
// Intentionally not clickable/navigable to a detail page - this is a
// summary view only, so each row is a plain Card, not a link or button.

import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageSection } from '@shared/components/PageHeader.jsx';
import { EmptyState } from '@shared/components/EmptyState.jsx';
import { ApiErrorState } from '@shared/components/ApiErrorState.jsx';
import { Skeleton } from '@shared/components/Skeleton.jsx';
import { Card } from '@shared/components/Card.jsx';
import { Badge } from '@shared/components/Badge.jsx';
import { studentService } from '@shared/services/studentService.js';

// Same success/warning/danger scale used for mastery levels elsewhere
// (dashboard, reports), applied here to average quiz accuracy.
function accuracyTone(accuracy) {
  if (accuracy == null) return 'muted';
  if (accuracy >= 80) return 'success';
  if (accuracy >= 50) return 'warning';
  return 'danger';
}

// "Priya Sharma" -> "PS", "ananya@example.com" (no name on file) -> "AN".
function initials(name) {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function StudentsPage() {
  const [students, setStudents] = useState(null);
  const [error, setError] = useState(null);

  async function load() {
    setError(null);
    try { setStudents(await studentService.getAll()); } catch (err) { setError(err); }
  }

  async function handleBlockToggle(student) {
    try {
      const updated = await studentService.setBlocked(student.id, student.blocked);
      setStudents((current) => current.map((item) => item.id === student.id ? { ...item, blocked: updated.blocked } : item));
    } catch (err) {
      setError(err);
    }
  }

  useEffect(() => { load(); }, []);

  if (error) return <PageSection eyebrow="People" title="Students"><ApiErrorState onRetry={load} /></PageSection>;
  if (!students) return <PageSection eyebrow="People" title="Students"><Skeleton count={4} height={92} /></PageSection>;

  return (
    <PageSection
      eyebrow="People"
      title="Students"
      actions={students.length > 0 && (
        <p className="muted">{students.length} registered {students.length === 1 ? 'student' : 'students'}</p>
      )}
    >
      {students.length === 0 ? (
        <EmptyState title="No students yet">
          Registered students and their quiz performance will appear here.
        </EmptyState>
      ) : (
        <div className="list">
          {students.map((student) => (
            <Card key={student.id}>
              <div className="student-row">
                <div className="student-identity">
                  <span className="student-avatar" aria-hidden="true">{initials(student.name)}</span>
                  <div>
                    <div className="row" style={{ gap: 8 }}>
                      <strong>{student.name}</strong>
                      {student.blocked && <Badge tone="danger">Blocked</Badge>}
                    </div>
                    <p className="muted">{student.username}</p>
                  </div>
                </div>

                <div className="student-subjects">
                  {student.subjects?.length ? (
                    <div className="chip-row">
                      {student.subjects.map((subject) => (
                        <span className="subject-chip" key={subject}>{subject}</span>
                      ))}
                    </div>
                  ) : (
                    <p className="muted">{student.attempts > 0 ? 'Quiz activity recorded' : 'No quiz activity yet'}</p>
                  )}
                </div>

                <div className="student-stats">
                  <Badge tone={accuracyTone(student.accuracy)}>
                    {student.accuracy == null ? 'No attempts yet' : `${student.accuracy}% accuracy`}
                  </Badge>
                  <p className="muted">{student.attempts} quiz {student.attempts === 1 ? 'attempt' : 'attempts'}</p>
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <button
                    type="button"
                    className="button student-block-button"
                    onClick={() => handleBlockToggle(student)}
                  >
                    {student.blocked ? 'Unblock' : 'Block'}
                  </button>
                  <Link className="button secondary" to={`/admin/students/${encodeURIComponent(student.id)}`}>View</Link>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </PageSection>
  );
}
