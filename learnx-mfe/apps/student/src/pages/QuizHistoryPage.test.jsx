import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QuizHistoryPage } from './QuizHistoryPage.jsx';

vi.mock('../useLearnxData.js', () => ({ useLearnxData: vi.fn() }));

import { useLearnxData } from '../useLearnxData.js';

const subjects = [
  { id: 'java', name: 'Java Programming' },
  { id: 'javascript', name: 'JavaScript' },
  { id: 'python', name: 'Python' },
];

const topics = [
  { id: 'oop', subjectId: 'java', name: 'OOP Concepts' },
  { id: 'variables', subjectId: 'java', name: 'Variables' },
  { id: 'arrays', subjectId: 'javascript', name: 'Arrays' },
];

const attempts = [
  { id: 'java-old', subjectId: 'java', topicId: 'oop', quizType: 'TOPIC', score: 60, total: 10, date: '2026-08-29T10:00:00Z', questionResults: [] },
  { id: 'java-subject', subjectId: 'java', topicId: null, quizType: 'SUBJECT', score: 80, total: 10, date: '2026-09-03T10:00:00Z', questionResults: [] },
  { id: 'java-new', subjectId: 'java', topicId: 'variables', quizType: 'TOPIC', score: 90, total: 10, date: '2026-09-05T10:00:00Z', questionResults: [] },
  { id: 'java-fourth', subjectId: 'java', topicId: 'oop', quizType: 'TOPIC', score: 70, total: 10, date: '2026-09-06T10:00:00Z', questionResults: [] },
  { id: 'js-one', subjectId: 'javascript', topicId: 'arrays', quizType: 'TOPIC', score: 75, total: 8, date: '2026-09-02T10:00:00Z', questionResults: [] },
  { id: 'python-one', subjectId: 'python', topicId: null, quizType: 'SUBJECT', score: 88, total: 5, date: '2026-09-01T10:00:00Z', questionResults: [] },
];

function mockData(overrides = {}) {
  useLearnxData.mockReturnValue({
    data: { subjects, topics, questions: [], resources: [], attempts, report: {} },
    error: null,
    refresh: vi.fn(),
    ...overrides,
  });
}

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname}</output>;
}

function renderHistory() {
  return render(
    <MemoryRouter initialEntries={['/student/quiz-history']}>
      <Routes>
        <Route path="/student/quiz-history" element={<><QuizHistoryPage /><LocationProbe /></>} />
        <Route path="/student/quiz-history/:attemptId" element={<LocationProbe />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 });
  mockData();
});

describe('QuizHistoryPage', () => {
  it('renders attempts grouped by subject, with subject quizzes only once', () => {
    renderHistory();

    expect(screen.getByRole('heading', { name: 'Quiz History' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Java Programming' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'JavaScript' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Python' })).toBeInTheDocument();
    expect(screen.getAllByText('Subject Quiz')).toHaveLength(2);
    expect(screen.getByText('OOP Concepts')).toBeInTheDocument();
    expect(screen.getByText('Variables')).toBeInTheDocument();
  });

  it('orders each subject newest first and displays score and question count', () => {
    renderHistory();

    const javaSection = screen.getByRole('heading', { name: 'Java Programming' }).closest('section');
    const cards = javaSection.querySelectorAll('.attempt-card');
    expect(cards[0]).toHaveTextContent('70%');
    expect(cards[1]).toHaveTextContent('90%');
    expect(cards[2]).toHaveTextContent('80%');
    expect(cards[0]).toHaveTextContent('0 / 10');
  });

  it('moves only the selected subject carousel and disables controls at boundaries', () => {
    renderHistory();

    const javaSection = screen.getByRole('heading', { name: 'Java Programming' }).closest('section');
    const javaNext = javaSection.querySelector('[aria-label="Next Java Programming attempts"]');
    const javaPrevious = javaSection.querySelector('[aria-label="Previous Java Programming attempts"]');
    expect(javaPrevious).toBeDisabled();
    expect(javaNext).not.toBeDisabled();

    fireEvent.click(javaNext);
    expect(javaSection.querySelector('.attempt-card')).toHaveTextContent('90%');
    expect(screen.getByRole('heading', { name: 'JavaScript' }).closest('section')).toHaveTextContent('75%');
  });

  it('identifies the selected attempt for the next phase', () => {
    renderHistory();

    fireEvent.click(screen.getAllByRole('button', { name: /View Details/ })[0]);
    expect(screen.getByTestId('location')).toHaveTextContent('/student/quiz-history/java-fourth');
  });

  it('renders useful loading, error, and empty states', () => {
    useLearnxData.mockReturnValue({ data: null, error: null, refresh: vi.fn() });
    const { unmount } = renderHistory();
    expect(screen.getByText('Quiz History')).toBeInTheDocument();
    expect(screen.getAllByRole('status').length).toBeGreaterThanOrEqual(0);
    unmount();

    const refresh = vi.fn();
    useLearnxData.mockReturnValue({ data: null, error: new Error('offline'), refresh });
    renderHistory();
    expect(screen.getByText('Unable to connect to LearnX API')).toBeInTheDocument();

    useLearnxData.mockReturnValue({ data: { subjects, topics, attempts: [], questions: [], resources: [], report: {} }, error: null, refresh: vi.fn() });
    renderHistory();
    expect(screen.getByText('No quiz attempts yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse Subjects' })).toBeInTheDocument();
  });
});
