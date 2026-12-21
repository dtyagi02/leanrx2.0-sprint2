// Browse available subjects with search, difficulty filtering, and enrollment status.

import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageSection } from '@shared/components/PageHeader.jsx';
import { ApiErrorState } from '@shared/components/ApiErrorState.jsx';
import { Badge } from '@shared/components/Badge.jsx';
import { Card } from '@shared/components/Card.jsx';
import { EmptyState } from '@shared/components/EmptyState.jsx';
import { ProgressBar } from '@shared/components/ProgressBar.jsx';
import { Skeleton } from '@shared/components/Skeleton.jsx';
import { subjectService } from '@shared/services/subjectService.js';
import { enrollmentService } from '@shared/services/enrollmentService.js';
import { useLearnxData } from '../useLearnxData.js';

function statusBadgeProps(enrollment) {
  if (!enrollment) return null;
  if (enrollment.status === 'COMPLETED') return { tone: 'success', label: 'Completed' };
  if (enrollment.status === 'IN_PROGRESS') return { tone: 'warning', label: `In Progress · ${enrollment.progressPercent ?? 0}%` };
  return { tone: 'neutral', label: 'Enrolled' };
}

export function SubjectsPage() {
  const { data, error, refresh, enroll } = useLearnxData();
  const [searchQuery, setSearchQuery] = useState('');
  const [difficulty, setDifficulty] = useState('');
  const [filteredSubjects, setFilteredSubjects] = useState(null);
  const [searching, setSearching] = useState(false);
  const [enrollingId, setEnrollingId] = useState(null);
  const [actionError, setActionError] = useState(null);

  useEffect(() => {
    if (!data) return undefined;
    const trimmed = searchQuery.trim();
    if (!trimmed && !difficulty) {
      setFilteredSubjects(null);
      setSearching(false);
      return undefined;
    }

    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await subjectService.search({ q: trimmed, difficulty });
        if (!cancelled) setFilteredSubjects(res.items);
      } catch {
        if (!cancelled) {
          const fallback = (data.subjects || []).filter((subject) => {
            const matchesQuery = !trimmed
              || subject.name?.toLowerCase().includes(trimmed.toLowerCase())
              || subject.description?.toLowerCase().includes(trimmed.toLowerCase());
            const matchesDifficulty = !difficulty || subject.difficulty === difficulty;
            return matchesQuery && matchesDifficulty;
          });
          setFilteredSubjects(fallback);
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [data, searchQuery, difficulty]);

  async function handleEnroll(subjectId) {
    setEnrollingId(subjectId);
    setActionError(null);
    try {
      if (enroll) {
        await enroll(subjectId);
      } else {
        await enrollmentService.enroll(subjectId);
        await refresh();
      }
    } catch (err) {
      if (err?.status === 409 && !/archived/i.test(err?.message || '')) {
        await refresh();
      } else {
        setActionError(err?.message || 'Unable to enroll in this subject.');
      }
    } finally {
      setEnrollingId(null);
    }
  }

  if (error) return <PageSection eyebrow="Explore freely" title="Connection problem"><ApiErrorState onRetry={refresh} /></PageSection>;

  if (!data) return <PageSection eyebrow="Explore freely" title="Subjects"><Skeleton count={2} height={100} /></PageSection>;

  const subjectsToDisplay = filteredSubjects ?? data.subjects;
  const enrollmentMap = new Map(
    (data.enrollments || []).map((enrollment) => [String(enrollment.subjectId), enrollment]),
  );

  return (
    <PageSection eyebrow="Explore freely" title="Subjects">
      <div className="toolbar" style={{ marginBottom: 16, gap: 12, flexWrap: 'wrap' }}>
        <input
          type="search"
          aria-label="Search subjects"
          placeholder="Search subjects..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          style={{ flex: '1 1 220px' }}
        />
        <select
          aria-label="Filter by difficulty"
          value={difficulty}
          onChange={(e) => setDifficulty(e.target.value)}
        >
          <option value="">All difficulties</option>
          <option value="Beginner">Beginner</option>
          <option value="Intermediate">Intermediate</option>
          <option value="Advanced">Advanced</option>
        </select>
      </div>

      {actionError && <p role="alert" className="tag danger" style={{ marginBottom: 12 }}>{actionError}</p>}

      {searching && <p className="muted" style={{ marginBottom: 12 }}>Searching subjects&hellip;</p>}

      {subjectsToDisplay.length === 0 ? (
        <EmptyState title={searchQuery || difficulty ? 'No matching subjects' : 'No subjects available yet'}>
          {searchQuery || difficulty
            ? 'Try clearing your search or difficulty filter.'
            : 'Check back once your admin has published a subject.'}
        </EmptyState>
      ) : (
        <div className="list">
          {subjectsToDisplay.map((subject) => {
            const enrollment = enrollmentMap.get(String(subject.id));
            const status = statusBadgeProps(enrollment);

            return (
              <Card key={subject.id}>
                <div className="row" style={{ alignItems: 'flex-start', gap: 16 }}>
                  {subject.image && <img className="subject-image" src={subject.image} alt="" />}
                  <div style={{ flex: 1 }}>
                    <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                      <strong>{subject.name}</strong>
                      {subject.difficulty && <Badge tone="neutral">{subject.difficulty}</Badge>}
                      {status && <Badge tone={status.tone}>{status.label}</Badge>}
                    </div>
                    <p className="muted" style={{ marginTop: 6 }}>{subject.description}</p>
                    {enrollment && (
                      <div style={{ marginTop: 10 }}>
                        <ProgressBar
                          percent={enrollment.progressPercent ?? 0}
                          label={`${subject.name} completion`}
                        />
                        <p className="muted" style={{ marginTop: 6 }}>
                          {enrollment.completedTopicsCount ?? 0} of {enrollment.totalTopicsCount ?? 0} topics completed
                        </p>
                      </div>
                    )}
                  </div>
                  <div className="toolbar" style={{ gap: 8 }}>
                    {enrollment ? (
                      <Link className="button" to={`/student/subjects/${subject.id}`}>
                        Open Course
                      </Link>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="button"
                          disabled={enrollingId === subject.id}
                          onClick={() => handleEnroll(subject.id)}
                        >
                          {enrollingId === subject.id ? 'Enrolling\u2026' : 'Enroll'}
                        </button>
                        <Link className="button secondary" to={`/student/subjects/${subject.id}`}>
                          Preview
                        </Link>
                      </>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </PageSection>
  );
}
