// Subject management (brief section 9): list every subject as a card with
// its topic/question/resource counts, plus add/edit/archive.

import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Pencil, Trash2 } from 'lucide-react';
import { PageSection } from '@shared/components/PageHeader.jsx';
import { ApiErrorState } from '@shared/components/ApiErrorState.jsx';
import { Badge } from '@shared/components/Badge.jsx';
import { Card } from '@shared/components/Card.jsx';
import { Modal } from '@shared/components/Modal.jsx';
import { RecordForm } from '@shared/components/RecordForm.jsx';
import { Skeleton } from '@shared/components/Skeleton.jsx';
import { EmptyState } from '@shared/components/EmptyState.jsx';
import { subjectService } from '@shared/services/subjectService.js';
import { topicService } from '@shared/services/topicService.js';
import { questionService } from '@shared/services/questionService.js';
import { resourceService } from '@shared/services/resourceService.js';

const SUBJECT_FIELDS = [
  { name: 'name', label: 'Subject name', type: 'text', required: true },
  { name: 'difficulty', label: 'Difficulty', type: 'select', options: ['Beginner', 'Intermediate', 'Advanced'] },
  { name: 'image', label: 'Thumbnail image URL', type: 'text' },
  { name: 'description', label: 'Description', type: 'textarea', required: true, full: true },
];

export function SubjectsPage() {
  const [subjects, setSubjects] = useState(null);
  const [counts, setCounts] = useState({});
  const [editing, setEditing] = useState(null); // null = closed, {} = new, object = editing
  const [error, setError] = useState(null);

  async function load() {
    setError(null);
    try {
      const [subjectList, topics, questions, resources] = await Promise.all([
        subjectService.getAll(),
        topicService.getAll(),
        questionService.getAll(),
        resourceService.getAll(),
      ]);
      setSubjects(subjectList);
      setCounts(
        Object.fromEntries(
          subjectList.map((subject) => {
            const subjectTopics = topics.filter((t) => t.subjectId === subject.id);
            const topicIds = new Set(subjectTopics.map((t) => t.id));
            return [
              subject.id,
              {
                topics: subjectTopics.length,
                questions: questions.filter((q) => q.subjectId === subject.id).length,
                resources: resources.filter((r) => topicIds.has(r.topicId)).length,
              },
            ];
          })
        )
      );
    } catch (err) {
      setSubjects(null);
      setError(err);
    }
  }

  useEffect(() => { load(); }, []);

  async function handleSave(draft) {
    await subjectService.save(draft);
    setEditing(null);
    load();
  }

  async function handleDelete(id) {
    const subjectName = subjects?.find((subject) => subject.id === id)?.name ?? 'this subject';
    const confirmed = window.confirm(`Are you sure you want to delete "${subjectName}"?`);
    if (!confirmed) return;

    try {
      await subjectService.remove(id);
      await load();
    } catch (err) {
      setError(err);
    }
  }

  if (error) {
    return (
      <PageSection eyebrow="Content management" title="Subjects">
        <ApiErrorState onRetry={load} />
      </PageSection>
    );
  }

  return (
    <PageSection
      eyebrow="Content management"
      title="Subjects"
      actions={<button className="button" onClick={() => setEditing({})}><Plus size={18} />Add Subject</button>}
    >
      {subjects === null && <Skeleton count={3} height={100} />}

      {subjects?.length === 0 && (
        <EmptyState title="No subjects yet" action={<button className="button" onClick={() => setEditing({})}>Add your first subject</button>}>
          Subjects are the top level of the curriculum - add one to start building topics, questions and resources.
        </EmptyState>
      )}

      {subjects?.length > 0 && (
        <div className="list">
          {subjects.map((subject) => {
            const subjectCounts = counts[subject.id] || { topics: 0, questions: 0, resources: 0 };
            return (
              <Card key={subject.id}>
                <div className="row">
                  <Link to={`/admin/subjects/${subject.id}`} style={{ display: 'flex', gap: 14, alignItems: 'center', textDecoration: 'none', color: 'inherit', flex: 1 }}>
                    {subject.image && <img className="subject-image" src={subject.image} alt="" />}
                    <div>
                      <div className="row" style={{ gap: 8 }}>
                        <strong>{subject.name}</strong>
                        {subject.difficulty && <Badge tone="neutral">{subject.difficulty}</Badge>}
                      </div>
                      <p className="muted">
                        {subjectCounts.topics} Topics &middot; {subjectCounts.questions} Questions &middot; {subjectCounts.resources} Resources
                      </p>
                    </div>
                  </Link>
                  <div className="toolbar">
                    <button className="profile" aria-label={`Edit ${subject.name}`} onClick={() => setEditing(subject)}><Pencil size={17} /></button>
                    <button className="profile" aria-label={`Delete ${subject.name}`} onClick={() => handleDelete(subject.id)}><Trash2 size={17} /></button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {editing && (
        <SubjectEditor
          item={editing.id ? editing : null}
          subjects={subjects || []}
          onClose={() => setEditing(null)}
          onSave={handleSave}
        />
      )}
    </PageSection>
  );
}

function SubjectEditor({ item, subjects, onClose, onSave }) {
  const [draft, setDraft] = useState(item || {});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);

  async function submit(e) {
    e.preventDefault();
    const normalizedName = (draft.name || '').trim().toLowerCase();
    const duplicate = subjects.some((subject) => (
      subject.id !== item?.id && subject.name.trim().toLowerCase() === normalizedName
    ));
    if (duplicate) {
      setSaveError(new Error('A subject with this name already exists.'));
      return;
    }

    setSaving(true);
    setSaveError(null);
    try {
      await onSave(draft);
    } catch (err) {
      setSaveError(err);
      setSaving(false);
    }
  }

  return (
    <Modal titleId="subject-editor-title" title={item ? 'Edit subject' : 'Add subject'} onClose={onClose}>
      <form onSubmit={submit}>
        <RecordForm fields={SUBJECT_FIELDS} draft={draft} onChange={setDraft} />
        {saveError && <p role="alert" className="error">{saveError.message || 'Unable to save subject.'}</p>}
        <div className="toolbar" style={{ marginTop: 20 }}>
          <button className="button" type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save changes'}</button>
          <button type="button" className="button secondary" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Modal>
  );
}
