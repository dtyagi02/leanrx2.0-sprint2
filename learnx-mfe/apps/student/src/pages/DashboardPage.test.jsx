import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { DashboardPage } from './DashboardPage.jsx';

vi.mock('../useLearnxData.js', () => ({ useLearnxData: vi.fn() }));

import { useLearnxData } from '../useLearnxData.js';

const baseData = {
  subjects: [{ id: 'java', name: 'Java Programming' }],
  topics: [
    { id: 'oop', subjectId: 'java', name: 'OOP Concepts', description: 'Object-oriented basics', estimatedMinutes: 10 },
    { id: 'exceptions', subjectId: 'java', name: 'Exception Handling', description: 'Errors and recovery', estimatedMinutes: 12 },
  ],
  resources: [],
  attempts: [
    {
      id: 'attempt-1',
      subjectId: 'java',
      topicId: 'oop',
      quizType: 'TOPIC',
      score: 60,
      total: 10,
      date: '2026-09-02T10:00:00Z',
      questionResults: [
        { questionId: 'q1', correct: true },
        { questionId: 'q2', correct: false },
      ],
    },
    {
      id: 'attempt-2',
      subjectId: 'java',
      topicId: 'oop',
      quizType: 'TOPIC',
      score: 80,
      total: 10,
      date: '2026-09-05T12:00:00Z',
      questionResults: [
        { questionId: 'q3', correct: true },
        { questionId: 'q4', correct: true },
      ],
    },
  ],
  report: {
    accuracy: 70,
    attempts: [
      { id: 'attempt-1', score: 60, topicScores: [{ topicId: 'oop', score: 60 }] },
      { id: 'attempt-2', score: 80, topicScores: [{ topicId: 'oop', score: 80 }] },
    ],
    strong: [{ id: 'oop', name: 'OOP Concepts', score: 80, level: 'Strong' }],
    weak: [{ id: 'exceptions', name: 'Exception Handling', score: 55, level: 'Needs attention' }],
    developing: [{ id: 'custom', name: 'Custom', score: 65, level: 'Developing' }],
    next: { id: 'exceptions', name: 'Exception Handling', level: 'Needs attention', description: 'Practice more' },
    topics: [
      { id: 'oop', name: 'OOP Concepts', score: 80, level: 'Strong', subjectId: 'java' },
      { id: 'exceptions', name: 'Exception Handling', score: 55, level: 'Needs attention', subjectId: 'java' },
    ],
  },
};

function renderDashboard(data = baseData) {
  useLearnxData.mockReturnValue({ data, error: null, refresh: vi.fn() });
  return render(
    <MemoryRouter>
      <DashboardPage />
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('DashboardPage', () => {
  it('shows the newest quiz as Recent Quiz and links to its details page', () => {
    renderDashboard();

    const recentQuizCard = screen.getByRole('heading', { name: 'Recent Quiz' }).closest('.card');
    expect(screen.getByRole('heading', { name: 'Recent Quiz' })).toBeInTheDocument();
    expect(within(recentQuizCard).getByRole('heading', { name: 'Java Programming' })).toBeInTheDocument();
    expect(within(recentQuizCard).getByText(/OOP Concepts/)).toBeInTheDocument();
    expect(within(recentQuizCard).getByText(/Topic Quiz/)).toBeInTheDocument();
    expect(within(recentQuizCard).getByText('80%')).toBeInTheDocument();
    expect(within(recentQuizCard).getByText(/2 \/ 10 correct/)).toBeInTheDocument();
    expect(within(recentQuizCard).getByText('Sep 5, 2026')).toBeInTheDocument();
    expect(within(recentQuizCard).getByRole('link', { name: /View Details/i })).toHaveAttribute('href', '/student/quiz-history/attempt-2');
  });

  it('renders a study snapshot instead of duplicating the next-topic recommendation', () => {
    renderDashboard();

    const snapshotHeading = screen.getByRole('heading', { name: '2 topics assessed' });
    const snapshotCard = snapshotHeading.closest('.card');

    expect(snapshotHeading).toBeInTheDocument();
    expect(within(snapshotCard).getByText(/0 topics are still waiting/)).toBeInTheDocument();
    expect(within(snapshotCard).getByRole('link', { name: /View progress/i })).toHaveAttribute('href', '/student/progress');
  });

  it('shows the latest attempt independently for each subject, newest first', () => {
    const data = {
      ...baseData,
      subjects: [
        { id: 'java', name: 'Java Programming' },
        { id: 'python', name: 'Python' },
        { id: 'database', name: 'Database' },
      ],
      attempts: [
        ...baseData.attempts,
        {
          id: 'python-old', subjectId: 'python', quizType: 'SUBJECT', score: 90, total: 10,
          date: '2026-08-30T10:00:00Z', questionResults: Array.from({ length: 9 }, () => ({ correct: true })),
        },
        {
          id: 'python-latest', subjectId: 'python', quizType: 'TOPIC', score: 82, total: 10,
          date: '2026-09-06T10:00:00Z', questionResults: Array.from({ length: 8 }, () => ({ correct: true })),
        },
        {
          id: 'database-latest', subjectId: 'database', quizType: 'SUBJECT', score: 68, total: 25,
          date: '2026-09-04T10:00:00Z', questionResults: Array.from({ length: 17 }, () => ({ correct: true })),
        },
      ],
    };
    renderDashboard(data);

    const resultsCard = screen.getByRole('heading', { name: 'Recent performance by subject' }).closest('.card');
    const rows = resultsCard.querySelectorAll('.dashboard-result-row');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('Python');
    expect(rows[0]).toHaveTextContent('82%');
    expect(rows[0]).toHaveTextContent('Topic Quiz');
    expect(rows[0]).not.toHaveTextContent('90%');
    expect(rows[1]).toHaveTextContent('Java Programming');
    expect(rows[1]).toHaveTextContent('80%');
    expect(rows[2]).toHaveTextContent('Database');
    expect(rows[2]).toHaveTextContent('68%');
    expect(within(resultsCard).getByRole('link', { name: /View quiz history/i })).toHaveAttribute('href', '/student/quiz-history');
  });

  it('limits the latest-results card to four subjects and offers all results', () => {
    const subjects = Array.from({ length: 5 }, (_, index) => ({ id: `subject-${index}`, name: `Subject ${index}` }));
    const attempts = subjects.map((subject, index) => ({
      id: `attempt-${index}`, subjectId: subject.id, quizType: 'SUBJECT', score: 50 + index,
      total: 10, date: `2026-09-${String(8 - index).padStart(2, '0')}T10:00:00Z`,
      questionResults: [],
    }));
    renderDashboard({ ...baseData, subjects, attempts });

    const resultsCard = screen.getByRole('heading', { name: 'Recent performance by subject' }).closest('.card');
    expect(resultsCard.querySelectorAll('.dashboard-result-row')).toHaveLength(4);
    expect(within(resultsCard).getByRole('link', { name: /View all results/i })).toBeInTheDocument();
  });

  it('shows a combined overall progress summary built from the real report data', () => {
    renderDashboard();

    expect(screen.getByRole('heading', { name: 'Overall Learning Progress' })).toBeInTheDocument();
    expect(screen.getByText('50%')).toBeInTheDocument();
    expect(screen.getByText('1 of 2 topics mastered')).toBeInTheDocument();
    expect(screen.getAllByText('Mastered').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Developing').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Needs practice').length).toBeGreaterThan(0);
  });

  it('shows empty states when the student has no quiz history yet', () => {
    renderDashboard({ ...baseData, attempts: [], report: { ...baseData.report, attempts: [], accuracy: 0, strong: [], weak: [], developing: [], next: null, topics: [] } });

    expect(screen.getByText('You haven\'t attempted a quiz yet.')).toBeInTheDocument();
    const recentQuizCard = screen.getByRole('heading', { name: 'Recent Quiz' }).closest('.card');
    expect(within(recentQuizCard).getByRole('link', { name: /Browse Subjects/i })).toHaveAttribute('href', '/student/subjects');
    expect(screen.getByRole('heading', { name: "You haven't completed a quiz yet." })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Take a quiz/i })).toHaveAttribute('href', '/student/subjects');
    expect(screen.getByText(/Choose a subject and take a quiz/)).toBeInTheDocument();
  });
});
