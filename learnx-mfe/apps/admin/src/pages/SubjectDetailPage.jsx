// Inside one subject: manage its topics, questions and resources from a
// single tabbed view (brief sections 10-12), instead of ten separate pages.

import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import * as Tabs from '@radix-ui/react-tabs';
import { Plus, Pencil, Trash2 } from 'lucide-react';
import { PageSection } from '@shared/components/PageHeader.jsx';
import { ApiErrorState } from '@shared/components/ApiErrorState.jsx';
import { Card } from '@shared/components/Card.jsx';
import { Modal } from '@shared/components/Modal.jsx';
import { RecordForm } from '@shared/components/RecordForm.jsx';
import { EmptyState } from '@shared/components/EmptyState.jsx';
import { Skeleton } from '@shared/components/Skeleton.jsx';
import { subjectService } from '@shared/services/subjectService.js';
import { topicService } from '@shared/services/topicService.js';
import { questionService } from '@shared/services/questionService.js';
import { resourceService } from '@shared/services/resourceService.js';

const TOPIC_FIELDS = [
  { name: 'name', label: 'Topic name', type: 'text', required: true },
  { name: 'difficulty', label: 'Difficulty', type: 'select', options: ['Beginner', 'Intermediate', 'Advanced'], required: true },
  { name: 'estimatedMinutes', label: 'Estimated minutes', type: 'number', required: true },
  { name: 'prerequisites', label: 'Prerequisites', type: 'text' },
  { name: 'description', label: 'Description', type: 'textarea', required: true, full: true },
];

const RESOURCE_FIELDS = (topics) => [
  { name: 'title', label: 'Title', type: 'text', required: true },
  { name: 'type', label: 'Type', type: 'select', options: ['Article', 'Video', 'Documentation', 'PDF', 'External Link'], required: true },
  { name: 'topicId', label: 'Topic', type: 'select', options: topics.map((t) => ({ value: t.id, label: t.name })), required: true },
  { name: 'estimatedMinutes', label: 'Estimated minutes', type: 'number', required: true },
  { name: 'url', label: 'URL', type: 'text', required: true, full: true },
  { name: 'description', label: 'Description', type: 'textarea', required: true, full: true },
];

const TABS = ['Topics', 'Questions', 'Resources'];

export function SubjectDetailPage() {
  const { subjectId } = useParams();
  const navigate = useNavigate();
  const [tab, setTab] = useState('Topics');
  const [subject, setSubject] = useState(null);
  const [topics, setTopics] = useState([]);
  const [questions, setQuestions] = useState([]);
  const [resources, setResources] = useState([]);
  const [editing, setEditing] = useState(null); // { kind, item }
  const [error, setError] = useState(null);

  async function load() {
    setError(null);
    try {
      const [subjectRecord, topicList, questionList, resourceList] = await Promise.all([
        subjectService.getById(subjectId),
        topicService.getBySubject(subjectId),
        questionService.getAll(),
        resourceService.getAll(),
      ]);
      setSubject(subjectRecord);
      setTopics(topicList);
      setQuestions(questionList.filter((q) => q.subjectId === subjectId));
      const topicIds = new Set(topicList.map((t) => t.id));
      setResources(resourceList.filter((r) => topicIds.has(r.topicId)));
    } catch (err) {
      setError(err);
    }
  }

  useEffect(() => { load(); }, [subjectId]);

  if (error) return <PageSection eyebrow="Subject" title="Connection problem"><ApiErrorState onRetry={load} /></PageSection>;
  if (subject === null) return <PageSection eyebrow="Subject" title="Loading&hellip;"><Skeleton count={4} /></PageSection>;
  if (!subject) return <EmptyState title="Subject not found">This subject may have been deleted.</EmptyState>;

  async function handleDelete(kind, id) {
    try {
      if (kind === 'Topics') await topicService.remove(id);
      if (kind === 'Questions') await questionService.remove(id);
      if (kind === 'Resources') await resourceService.remove(id);
      await load();
    } catch (err) {
      setError(err);
    }
  }

  async function handleSave(kind, item) {
    if (kind === 'Topics') await topicService.save({ ...item, subjectId });
    if (kind === 'Questions') await questionService.save({ ...item, subjectId });
    if (kind === 'Resources') await resourceService.save(item);
    setEditing(null);
    load();
  }

  return (
    <PageSection
      eyebrow="Subject"
      title={subject.name}
      actions={<button className="button secondary" onClick={() => navigate('/admin/subjects')}>Back to subjects</button>}
    >
      <Tabs.Root value={tab} onValueChange={setTab}>
        <Tabs.List className="tabs" aria-label="Subject sections">
          {TABS.map((t) => (
            <Tabs.Trigger key={t} value={t} className={tab === t ? 'tab active' : 'tab'}>{t}</Tabs.Trigger>
          ))}
        </Tabs.List>

        <Tabs.Content value="Topics">
          <TopicsTab topics={topics} onAdd={() => setEditing({ kind: 'Topics', item: {} })} onEdit={(t) => setEditing({ kind: 'Topics', item: t })} onDelete={(id) => handleDelete('Topics', id)} />
        </Tabs.Content>
        <Tabs.Content value="Questions">
          <QuestionsTab questions={questions} topics={topics} onAdd={() => setEditing({ kind: 'Questions', item: {} })} onEdit={(q) => setEditing({ kind: 'Questions', item: q })} onDelete={(id) => handleDelete('Questions', id)} />
        </Tabs.Content>
        <Tabs.Content value="Resources">
          <ResourcesTab resources={resources} topics={topics} onAdd={() => setEditing({ kind: 'Resources', item: {} })} onEdit={(r) => setEditing({ kind: 'Resources', item: r })} onDelete={(id) => handleDelete('Resources', id)} />
        </Tabs.Content>
      </Tabs.Root>

      {editing?.kind === 'Topics' && (
        <TopicEditor item={editing.item.id ? editing.item : null} onClose={() => setEditing(null)} onSave={(draft) => handleSave('Topics', draft)} />
      )}
      {editing?.kind === 'Questions' && (
        <QuestionEditor item={editing.item.id ? editing.item : null} topics={topics} onClose={() => setEditing(null)} onSave={(draft) => handleSave('Questions', draft)} />
      )}
      {editing?.kind === 'Resources' && (
        <ResourceEditor item={editing.item.id ? editing.item : null} topics={topics} onClose={() => setEditing(null)} onSave={(draft) => handleSave('Resources', draft)} />
      )}
    </PageSection>
  );
}

function TopicsTab({ topics, onAdd, onEdit, onDelete }) {
  return (
    <>
      <div className="toolbar"><button className="button" onClick={onAdd}><Plus size={18} />Add Topic</button></div>
      {topics.length === 0 ? (
        <EmptyState title="No topics yet">Add the first topic to start sequencing this subject.</EmptyState>
      ) : (
        <div className="list">
          {topics.map((topic) => (
            <Card key={topic.id}>
              <div className="row">
                <div>
                  <strong>{String(topic.order).padStart(2, '0')} {topic.name}</strong>
                  <p className="muted">{topic.description} &middot; {topic.estimatedMinutes} min &middot; {topic.difficulty}</p>
                </div>
                <div className="toolbar">
                  <button className="profile" aria-label={`Edit ${topic.name}`} onClick={() => onEdit(topic)}><Pencil size={17} /></button>
                  <button className="profile" aria-label={`Delete ${topic.name}`} onClick={() => onDelete(topic.id)}><Trash2 size={17} /></button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}

function QuestionsTab({ questions, topics, onAdd, onEdit, onDelete }) {
  const topicName = (id) => topics.find((t) => t.id === id)?.name || id;
  return (
    <>
      <div className="toolbar"><button className="button" onClick={onAdd}><Plus size={18} />Add Question</button></div>
      {questions.length === 0 ? (
        <EmptyState title="No questions yet">Add a question so students can be quizzed on this subject.</EmptyState>
      ) : (
        <div className="list">
          {questions.map((question) => (
            <Card key={question.id}>
              <div className="row">
                <div>
                  <strong>{question.question}</strong>
                  <p className="muted">{topicName(question.topicId)} &middot; {question.difficulty}</p>
                </div>
                <div className="toolbar">
                  <button className="profile" aria-label="Edit question" onClick={() => onEdit(question)}><Pencil size={17} /></button>
                  <button className="profile" aria-label="Delete question" onClick={() => onDelete(question.id)}><Trash2 size={17} /></button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}

function ResourcesTab({ resources, topics, onAdd, onEdit, onDelete }) {
  const topicName = (id) => topics.find((t) => t.id === id)?.name || id;
  return (
    <>
      <div className="toolbar"><button className="button" onClick={onAdd}><Plus size={18} />Add Resource</button></div>
      {resources.length === 0 ? (
        <EmptyState title="No resources yet" action={<button className="button" onClick={onAdd}>Add Resource</button>}>
          Add your first resource to help students learn a topic in this subject.
        </EmptyState>
      ) : (
        <div className="list">
          {resources.map((resource) => (
            <Card key={resource.id}>
              <div className="row">
                <div>
                  <strong>{resource.title}</strong>
                  <p className="muted">{resource.type} &middot; {topicName(resource.topicId)} &middot; {resource.estimatedMinutes} min</p>
                </div>
                <div className="toolbar">
                  <button className="profile" aria-label={`Edit ${resource.title}`} onClick={() => onEdit(resource)}><Pencil size={17} /></button>
                  <button className="profile" aria-label={`Delete ${resource.title}`} onClick={() => onDelete(resource.id)}><Trash2 size={17} /></button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}

function TopicEditor({ item, onClose, onSave }) {
  const [draft, setDraft] = useState(item || { order: 99 });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);

  async function submit(e) {
    e.preventDefault();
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
    <Modal titleId="topic-editor-title" title={item ? 'Edit topic' : 'Add topic'} onClose={onClose}>
      <form onSubmit={submit}>
        <RecordForm fields={TOPIC_FIELDS} draft={draft} onChange={setDraft} />
        {saveError && <p role="alert" className="error">{saveError.message || 'Unable to save topic.'}</p>}
        <div className="toolbar" style={{ marginTop: 20 }}>
          <button className="button" type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save changes'}</button>
          <button type="button" className="button secondary" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Modal>
  );
}

function ResourceEditor({ item, topics, onClose, onSave }) {
  const [draft, setDraft] = useState(item || { topicId: topics[0]?.id });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);

  async function submit(e) {
    e.preventDefault();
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
    <Modal titleId="resource-editor-title" title={item ? 'Edit resource' : 'Add resource'} onClose={onClose}>
      <form onSubmit={submit}>
        <RecordForm fields={RESOURCE_FIELDS(topics)} draft={draft} onChange={setDraft} />
        {saveError && <p role="alert" className="error">{saveError.message || 'Unable to save resource.'}</p>}
        <div className="toolbar" style={{ marginTop: 20 }}>
          <button className="button" type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save changes'}</button>
          <button type="button" className="button secondary" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Modal>
  );
}

// Questions need two extra controls beyond RecordForm: the four answer
// options, and which one is correct - kept local to this file since it's
// the only place a question is edited.
function QuestionEditor({ item, topics, onClose, onSave }) {
  const [draft, setDraft] = useState(item || { topicId: topics[0]?.id, options: ['', '', '', ''], correctAnswer: 0 });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const fields = [
    { name: 'question', label: 'Question', type: 'textarea', required: true, full: true },
    { name: 'topicId', label: 'Topic', type: 'select', options: topics.map((t) => ({ value: t.id, label: t.name })), required: true },
    { name: 'difficulty', label: 'Difficulty', type: 'select', options: ['Easy', 'Medium', 'Hard'], required: true },
  ];

  function updateOption(index, value) {
    const options = [...draft.options];
    options[index] = value;
    setDraft({ ...draft, options });
  }

  async function submit(e) {
    e.preventDefault();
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
    <Modal titleId="question-editor-title" title={item ? 'Edit question' : 'Add question'} onClose={onClose}>
      <form onSubmit={submit}>
        <RecordForm fields={fields} draft={draft} onChange={setDraft} />

        <fieldset style={{ border: 0, padding: 0, marginTop: 14 }}>
          <legend className="field" style={{ marginBottom: 8 }}>Answer options</legend>
          <div className="form-grid">
            {draft.options.map((option, index) => (
              <label className="field" key={index}>
                Option {String.fromCharCode(65 + index)}
                <input required value={option} onChange={(e) => updateOption(index, e.target.value)} />
              </label>
            ))}
          </div>
        </fieldset>

        <label className="field" style={{ marginTop: 14 }}>
          Correct answer
          <select value={draft.correctAnswer} onChange={(e) => setDraft({ ...draft, correctAnswer: Number(e.target.value) })}>
            {draft.options.map((option, index) => (
              <option value={index} key={index}>{option || `Option ${String.fromCharCode(65 + index)}`}</option>
            ))}
          </select>
        </label>

        <label className="field" style={{ marginTop: 14 }}>
          Explanation
          <textarea required value={draft.explanation || ''} onChange={(e) => setDraft({ ...draft, explanation: e.target.value })} />
        </label>

        {saveError && <p role="alert" className="error" style={{ marginTop: 12 }}>{saveError.message || 'Unable to save question.'}</p>}

        <div className="toolbar" style={{ marginTop: 20 }}>
          <button className="button" type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save changes'}</button>
          <button type="button" className="button secondary" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Modal>
  );
}
