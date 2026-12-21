// All questions across every subject (brief section 11), with the option to
// jump into a subject to add more. Editing reuses the same field layout as
// the per-subject question editor.

import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Pencil, Trash2 } from 'lucide-react';
import { PageSection } from '@shared/components/PageHeader.jsx';
import { ApiErrorState } from '@shared/components/ApiErrorState.jsx';
import { Card } from '@shared/components/Card.jsx';
import { Badge } from '@shared/components/Badge.jsx';
import { EmptyState } from '@shared/components/EmptyState.jsx';
import { Skeleton } from '@shared/components/Skeleton.jsx';
import { subjectService } from '@shared/services/subjectService.js';
import { topicService } from '@shared/services/topicService.js';
import { questionService } from '@shared/services/questionService.js';

export function QuestionsPage() {
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);

  async function load() {
    setError(null);
    try {
      const [questions, topics, subjects] = await Promise.all([
        questionService.getAll(),
        topicService.getAll(),
        subjectService.getAll(),
      ]);
      setState({ questions, topics, subjects });
    } catch (err) {
      setState(null);
      setError(err);
    }
  }

  useEffect(() => { load(); }, []);

  async function handleDelete(id) {
    await questionService.remove(id);
    load();
  }

  if (error) return <PageSection eyebrow="Content management" title="Questions"><ApiErrorState onRetry={load} /></PageSection>;
  if (!state) return <PageSection eyebrow="Content management" title="Questions"><Skeleton count={4} /></PageSection>;

  const topicName = (id) => state.topics.find((t) => t.id === id)?.name || id;
  const subjectName = (id) => state.subjects.find((s) => s.id === id)?.name || id;

  return (
    <PageSection eyebrow="Content management" title="Questions">
      {state.questions.length === 0 ? (
        <EmptyState title="No questions yet">
          Open a subject and add questions from its Questions tab.
        </EmptyState>
      ) : (
        <div className="list">
          {state.questions.map((question) => (
            <Card key={question.id}>
              <div className="row">
                <div>
                  <strong>{question.question}</strong>
                  <p className="muted">
                    <Link to={`/admin/subjects/${question.subjectId}`}>{subjectName(question.subjectId)}</Link>
                    {' '}&middot; {topicName(question.topicId)}
                  </p>
                </div>
                <div className="toolbar" style={{ alignItems: 'center' }}>
                  <Badge tone={question.difficulty === 'Hard' ? 'danger' : question.difficulty === 'Medium' ? 'warning' : 'success'}>{question.difficulty}</Badge>
                  <Link className="profile" aria-label="Edit in subject" to={`/admin/subjects/${question.subjectId}`}><Pencil size={17} /></Link>
                  <button className="profile" aria-label="Delete question" onClick={() => handleDelete(question.id)}><Trash2 size={17} /></button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </PageSection>
  );
}
