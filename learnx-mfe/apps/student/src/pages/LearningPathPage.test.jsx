import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LearningPathPage } from './LearningPathPage.jsx';

vi.mock('../useLearnxData.js', () => ({ useLearnxData: vi.fn() }));

import { useLearnxData } from '../useLearnxData.js';
import { analyseProgress } from '@shared/services/learningPathService.js';

const mockSubjects = [{ id: 'java', name: 'Java Programming', description: 'Master core Java concepts.' }];

const mockTopics = [
  { id: 't1', order: 1, name: 'Variables', subjectId: 'java', prerequisites: 'None' },
  { id: 't2', order: 2, name: 'Methods', subjectId: 'java', prerequisites: 'Variables' },
  { id: 't3', order: 3, name: 'OOP Fundamentals', subjectId: 'java', prerequisites: 'Methods' },
  { id: 't4', order: 4, name: 'Inheritance', subjectId: 'java', prerequisites: 'OOP Fundamentals' },
  { id: 't5', order: 5, name: 'Polymorphism', subjectId: 'java', prerequisites: 'OOP Fundamentals, Inheritance' },
  { id: 't6', order: 6, name: 'Interfaces', subjectId: 'java', prerequisites: 'Polymorphism' },
];

const mockResources = [
  { id: 'r-t5', topicId: 't5', title: 'Polymorphism Interactive Guide', estimatedMinutes: 15, url: 'https://learnx.test/poly' },
];

function setupReport(attempts, options = {}) {
  const report = analyseProgress(mockTopics, attempts, mockSubjects, {
    resources: mockResources,
    ...options,
  });
  return {
    subjects: mockSubjects,
    topics: mockTopics,
    resources: mockResources,
    attempts,
    report,
  };
}

function renderLearningPath(data) {
  useLearnxData.mockReturnValue({ data, error: null, refresh: vi.fn() });
  return render(
    <MemoryRouter>
      <LearningPathPage />
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('LearningPathPage UI', () => {
  it('shows a suggested first topic for an untouched subject', () => {
    renderLearningPath(setupReport([]));

    expect(screen.getByText(/SUGGESTED PATH/i)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Start with Variables/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Start This Path/i })).toHaveAttribute('href', '/student/topics/t1');
    expect(screen.queryByText(/0%/i)).not.toBeInTheDocument();
  });

  it('shows one clear focus while keeping mastered topics quiet in the route', () => {
    const attempts = [{
      id: 'att-crit',
      date: '2026-09-05T12:00:00Z',
      topicScores: [
        { topicId: 't1', score: 100, correct: 10, total: 10 },
        { topicId: 't2', score: 100, correct: 10, total: 10 },
        { topicId: 't3', score: 70, correct: 7, total: 10 },
        { topicId: 't4', score: 100, correct: 10, total: 10 },
        { topicId: 't5', score: 20, correct: 2, total: 10 },
        { topicId: 't6', score: 100, correct: 10, total: 10 },
      ],
    }];
    renderLearningPath(setupReport(attempts, { now: new Date('2026-09-06T12:00:00Z') }));

    expect(screen.getByText('67%')).toBeInTheDocument();
    expect(screen.getByText('4 / 6 topics mastered')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Polymorphism' })).toBeInTheDocument();
    expect(screen.getByText(/Strengthen OOP Fundamentals before continuing here/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /View Resources/i })).toHaveAttribute('href', '/student/topics/t5');
    expect(screen.getByRole('link', { name: /Review OOP Fundamentals/i })).toHaveAttribute('href', '/student/topics/t3');
    expect(screen.queryByText(/Adaptive Priority|Your Repair Plan|Near Mastery|Mastered Foundations|WHY THIS IS RECOMMENDED|SKIP WITH CONFIDENCE/i)).not.toBeInTheDocument();
  });

  it('uses a compact topic list and a practice action for a developing focus', () => {
    const attempts = [{
      id: 'att-developing',
      date: '2026-09-05T12:00:00Z',
      topicScores: [
        { topicId: 't1', score: 100, correct: 10, total: 10 },
        { topicId: 't2', score: 70, correct: 7, total: 10 },
        { topicId: 't3', score: 100, correct: 10, total: 10 },
        { topicId: 't4', score: 100, correct: 10, total: 10 },
        { topicId: 't5', score: 100, correct: 10, total: 10 },
        { topicId: 't6', score: 100, correct: 10, total: 10 },
      ],
    }];
    renderLearningPath(setupReport(attempts, { now: new Date('2026-09-06T12:00:00Z') }));

    expect(screen.getByRole('heading', { name: 'Methods' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /View Resources/i })).toHaveAttribute('href', '/student/topics/t2');
    expect(screen.getByRole('link', { name: /Practice Topic/i })).toHaveAttribute('href', '/student/quiz/t2');
    expect(screen.getAllByText('Variables').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Mastered').length).toBeGreaterThan(0);
  });

  it('shows a simple completion state when every topic is mastered', () => {
    const attempts = [{
      id: 'att-all',
      date: '2026-09-01T10:00:00Z',
      topicScores: mockTopics.map((topic) => ({ topicId: topic.id, score: 95, correct: 10, total: 10 })),
    }];
    renderLearningPath(setupReport(attempts, { now: new Date('2026-09-06T12:00:00Z') }));

    expect(screen.getByText(/ALL CAUGHT UP/i)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /mastery across this path/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Review Topics/i })).toHaveAttribute('href', '/student/subjects/java');
    expect(screen.queryByText(/Comprehensive Assessment|SUBJECT MASTERED/i)).not.toBeInTheDocument();
  });

  it('keeps review due and trend data behind the single recommendation', () => {
    const attempts = [
      {
        id: 'att-old',
        date: '2026-09-01T10:00:00Z',
        topicScores: mockTopics.map((topic) => ({
          topicId: topic.id,
          score: topic.id === 't2' ? 40 : 90,
          correct: topic.id === 't2' ? 4 : 9,
          total: 10,
        })),
      },
      {
        id: 'att-new',
        date: '2026-09-25T10:00:00Z',
        topicScores: [{ topicId: 't2', score: 60, correct: 6, total: 10 }],
      },
    ];
    renderLearningPath(setupReport(attempts, { now: new Date('2026-09-26T12:00:00Z') }));

    expect(screen.getByRole('heading', { name: 'Variables' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Practice Topic/i })).toHaveAttribute('href', '/student/quiz/t1');
    expect(screen.queryByRole('heading', { name: /Review Due/i })).not.toBeInTheDocument();
  });

  it('uses the most recent attempt subject for the learning path', () => {
    const subjects = [
      { id: 'java', name: 'Java Programming', description: 'Core Java' },
      { id: 'math', name: 'Mathematics', description: 'Problem solving' },
    ];
    const topics = [
      { id: 'j1', order: 1, name: 'Java Basics', subjectId: 'java', prerequisites: 'None' },
      { id: 'm1', order: 1, name: 'Algebra', subjectId: 'math', prerequisites: 'None' },
    ];
    const attempts = [
      {
        id: 'older',
        date: '2026-09-01T10:00:00Z',
        subjectId: 'java',
        topicScores: [{ topicId: 'j1', score: 80, correct: 8, total: 10 }],
      },
      {
        id: 'newer',
        date: '2026-09-05T10:00:00Z',
        subjectId: 'math',
        topicScores: [{ topicId: 'm1', score: 50, correct: 5, total: 10 }],
      },
    ];
    const report = analyseProgress(topics, attempts, subjects);
    renderLearningPath({ subjects, topics, resources: [], attempts, report });

    expect(screen.getByRole('heading', { name: 'Mathematics' })).toBeInTheDocument();
    expect(screen.getAllByText(/Algebra/i).length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: /Continue Learning|Practice Topic/i })).toBeInTheDocument();
  });

  it('offers untouched subjects and starts them from their first ordered topic', () => {
    const subjects = [
      { id: 'java', name: 'Java Programming' },
      { id: 'math', name: 'Mathematics' },
    ];
    const topics = [
      { id: 'j1', order: 1, name: 'Java Basics', subjectId: 'java', prerequisites: 'None' },
      { id: 'm2', order: 2, name: 'Geometry', subjectId: 'math', prerequisites: 'None' },
      { id: 'm1', order: 1, name: 'Algebra', subjectId: 'math', prerequisites: 'None' },
    ];
    const attempts = [{
      id: 'java-attempt', date: '2026-09-05T10:00:00Z', subjectId: 'java',
      topicScores: [{ topicId: 'j1', score: 80, correct: 8, total: 10 }],
    }];
    const report = analyseProgress(topics, attempts, subjects);
    renderLearningPath({ subjects, topics, resources: [], attempts, report });

    fireEvent.click(screen.getByRole('button', { name: 'Mathematics' }));
    expect(screen.getByRole('heading', { name: 'Start with Algebra.' })).toBeInTheDocument();
    expect(screen.getByText(/suggested path/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Start This Path/i })).toHaveAttribute('href', '/student/topics/m1');
  });
});
