import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Lock } from 'lucide-react';
import { ApiErrorState } from '@shared/components/ApiErrorState.jsx';
import { Badge } from '@shared/components/Badge.jsx';
import { Card } from '@shared/components/Card.jsx';
import { EmptyState } from '@shared/components/EmptyState.jsx';
import { PageSection } from '@shared/components/PageHeader.jsx';
import { Skeleton } from '@shared/components/Skeleton.jsx';
import { subjectService } from '@shared/services/subjectService.js';

export function PublicSubjectPage() {
  const { subjectId } = useParams();
  const [subject, setSubject] = useState(undefined);
  const [error, setError] = useState(null);

  async function load() {
    setError(null);
    try {
      const found = await subjectService.getById(subjectId, { suppressUnauthorizedEvent: true });
      setSubject(found);
    } catch (err) {
      setError(err);
      setSubject(null);
    }
  }

  useEffect(() => {
    load();
  }, [subjectId]);

  if (error) {
    return (
      <main className="landing" style={{ padding: '48px 24px', maxWidth: 880, margin: '0 auto' }}>
        <PageSection eyebrow="Course Catalog" title="Connection problem">
          <ApiErrorState onRetry={load} />
        </PageSection>
      </main>
    );
  }

  if (subject === undefined) {
    return (
      <main className="landing" style={{ padding: '48px 24px', maxWidth: 880, margin: '0 auto' }}>
        <PageSection eyebrow="Course Catalog" title="Loading course...">
          <Skeleton count={2} height={100} />
        </PageSection>
      </main>
    );
  }

  if (!subject) {
    return (
      <main className="landing" style={{ padding: '48px 24px', maxWidth: 880, margin: '0 auto' }}>
        <PageSection eyebrow="Course Catalog" title="Course not found">
          <EmptyState
            title="Course not found"
            action={<Link className="button" to="/">Back to catalog</Link>}
          >
            This course may have been removed or the identifier is invalid.
          </EmptyState>
        </PageSection>
      </main>
    );
  }

  return (
    <main className="landing" style={{ padding: '48px 24px', maxWidth: 880, margin: '0 auto' }}>
      <Link className="profile details-back" to="/">
        <ArrowLeft size={16} aria-hidden="true" /> Back to catalog
      </Link>
      <PageSection
        eyebrow="Course Details"
        title={subject.name}
        actions={subject.difficulty ? <Badge tone="neutral">{subject.difficulty}</Badge> : null}
      >
        <Card>
          <div className="row" style={{ gap: 18, alignItems: 'flex-start', flexWrap: 'wrap' }}>
            {subject.image && <img className="subject-image" src={subject.image} alt="" />}
            <div style={{ flex: 1 }}>
              <p>{subject.description}</p>
              <p className="muted" style={{ marginTop: 10 }}>
                <Lock size={14} style={{ verticalAlign: 'middle', marginRight: 6 }} aria-hidden="true" />
                Topics, learning resources, and adaptive quizzes unlock after registering or signing in and enrolling in this course.
              </p>
            </div>
          </div>
          <div className="toolbar" style={{ marginTop: 20, gap: 12, flexWrap: 'wrap' }}>
            <Link className="button" to={`/student/subjects/${encodeURIComponent(subject.id)}`}>
              Sign in or Register to Enroll <ArrowRight size={16} />
            </Link>
            <Link className="button secondary" to="/student">
              Go to Student Portal
            </Link>
          </div>
        </Card>
      </PageSection>
    </main>
  );
}
