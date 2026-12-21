// Admin dashboard: real counts of content, and honest empty states for
// anything student-related, since LearnX starts with zero real students
// (brief section 8 & 33 - never fabricate analytics).

import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageSection } from '@shared/components/PageHeader.jsx';
import { ApiErrorState } from '@shared/components/ApiErrorState.jsx';
import { StatCard } from '@shared/components/StatCard.jsx';
import { Card } from '@shared/components/Card.jsx';
import { Skeleton } from '@shared/components/Skeleton.jsx';
import { subjectService } from '@shared/services/subjectService.js';
import { topicService } from '@shared/services/topicService.js';
import { questionService } from '@shared/services/questionService.js';
import { resourceService } from '@shared/services/resourceService.js';
import { studentService } from '@shared/services/studentService.js';

export function OverviewPage() {
  const [counts, setCounts] = useState(null);
  const [error, setError] = useState(null);

  async function load() {
    setError(null);
    try {
      const [subjects, topics, questions, resources, students, metrics] = await Promise.all([
        subjectService.getAll(),
        topicService.getAll(),
        questionService.getAll(),
        resourceService.getAll(),
        studentService.getAll(),
        studentService.getMetrics(),
      ]);
      setCounts({ subjects: subjects.length, 
                  topics: topics.length, 
                  questions: questions.length, 
                  resources: resources.length, 
                  students: students.length, 
                  averageAccuracy: metrics.averageAccuracy, 
                  activeStudents: metrics.activeStudents 
      });
    } catch (err) {
      setCounts(null);
      setError(err);
    }
  }

  useEffect(() => { load(); }, []);

  if (error) {
    return (
      <PageSection eyebrow="Admin overview" title="A clear view of your learning content">
        <ApiErrorState onRetry={load} />
      </PageSection>
    );
  }

  if (!counts) {
    return (
      <PageSection eyebrow="Admin overview" title="A clear view of your learning content">
        <Skeleton count={4} height={90} />
      </PageSection>
    );
  }

  const metrics = [
    { label: 'Subjects', value: counts.subjects },
    { label: 'Topics', value: counts.topics },
    { label: 'Questions', value: counts.questions },
    { label: 'Resources', value: counts.resources },
    { label: 'Students', value: counts.students, emptyNote: 'No students have joined yet.' },
    { label: 'Average quiz performance', value: counts.averageAccuracy == null ? '\u2014' : `${counts.averageAccuracy}%` },
  ];

  return (
    <PageSection eyebrow="Admin overview" title="A clear view of your learning content">
      <div className="grid">
        {metrics.map((metric) => (
          <StatCard key={metric.label} {...metric} />
        ))}
      </div>

      <div className="split">
        <Card>
          <h2>Start shaping the curriculum</h2>
          <p className="muted">
            Add subjects, sequence topics, and connect questions or resources. Every change goes
            through the service layer, so swapping in the real API later is a one-file change.
          </p>
          <Link className="button" to="/admin/subjects">Manage subjects</Link>
        </Card>

        <Card>
          <h2>Student performance</h2>
          <p className="muted">{counts.activeStudents} students have recorded quiz activity.</p>
          <div className="toolbar" style={{ gap: 10 }}>
            <Link className="button" to="/admin/students">View students</Link>
            <Link className="button secondary" to="/admin/reports">View reports</Link>
          </div>
        </Card>
      </div>
    </PageSection>
  );
}
