import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QuizAttemptDetailsPage } from './QuizAttemptDetailsPage.jsx';

vi.mock('../useLearnxData.js', () => ({ useLearnxData: vi.fn() }));

import { useLearnxData } from '../useLearnxData.js';

const data = {
  subjects: [{ id: 'java', name: 'Java Programming' }],
  topics: [{ id: 'oop', subjectId: 'java', name: 'OOP Concepts' }],
  questions: [
    { id: 'q1', subjectId: 'java', topicId: 'oop', question: 'What is inheritance?', options: ['A', 'B'], correctAnswer: 1, explanation: 'Inheritance reuses behavior.' },
    { id: 'q2', subjectId: 'java', topicId: 'oop', question: 'Which keyword inherits a class?', options: ['implements', 'extends'], correctAnswer: 1, explanation: '' },
    { id: 'q3', subjectId: 'java', topicId: 'oop', question: 'What is polymorphism?', options: ['A', 'B'], correctAnswer: 0, explanation: '' },
  ],
  resources: [],
  report: {},
  attempts: [{
    id: 'attempt-1', subjectId: 'java', topicId: 'oop', quizType: 'TOPIC', score: 67, total: 3,
    date: '2026-09-05T10:30:00Z',
    topicScores: [{ topicId: 'oop', correct: 2, total: 3, score: 67 }],
    questionResults: [
      { questionId: 'q1', selectedAnswer: 1, correctAnswer: 1, correct: true },
      { questionId: 'q2', selectedAnswer: 0, correctAnswer: 1, correct: false },
      { questionId: 'q3', selectedAnswer: -1, correctAnswer: 0, correct: false },
    ],
  }],
};

function renderDetails(attemptId = 'attempt-1') {
  return render(
    <MemoryRouter initialEntries={[`/student/quiz-history/${attemptId}`]}>
      <Routes>
        <Route path="/student/quiz-history/:attemptId" element={<QuizAttemptDetailsPage />} />
        <Route path="/student/quiz-history" element={<p>History page</p>} />
        <Route path="/student/quiz/:topicId" element={<p>Topic quiz route</p>} />
        <Route path="/student/quiz/subject/:subjectId" element={<p>Subject quiz route</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  useLearnxData.mockReturnValue({ data, error: null, refresh: vi.fn() });
});

describe('QuizAttemptDetailsPage', () => {
  it('loads and identifies the exact topic attempt', () => {
    renderDetails();

    expect(screen.getByRole('heading', { name: 'Quiz Attempt Details' })).toBeInTheDocument();
    expect(screen.getByText('Java Programming')).toBeInTheDocument();
    expect(screen.getAllByText('OOP Concepts')).toHaveLength(2);
      expect(screen.getByText(/Topic Quiz/)).toBeInTheDocument();
    expect(screen.getAllByText('67%')).toHaveLength(2);
    expect(screen.getByText(/Completed Sep 5, 2026/)).toBeInTheDocument();
  });

  it('identifies a subject quiz without treating it as a topic quiz', () => {
    useLearnxData.mockReturnValue({
      data: { ...data, attempts: [{ ...data.attempts[0], id: 'subject-attempt', topicId: null, quizType: 'SUBJECT' }] },
      error: null,
      refresh: vi.fn(),
    });
    renderDetails('subject-attempt');

    expect(screen.getByText('Java Programming')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Subject Quiz' })).toBeInTheDocument();
    expect(screen.getAllByText(/Subject Quiz/)).toHaveLength(2);
  });

  it('displays summary counts, questions in original order, selected and correct answers', () => {
    renderDetails();

    expect(screen.getByText('1', { selector: 'div strong' })).toBeInTheDocument();
    expect(screen.getByText('3', { selector: 'div strong' })).toBeInTheDocument();
    expect(screen.getByText('Question 1: What is inheritance?')).toBeInTheDocument();
    expect(screen.getByText('Question 2: Which keyword inherits a class?')).toBeInTheDocument();
    expect(screen.getByText('Question 3: What is polymorphism?')).toBeInTheDocument();
      expect(screen.getAllByText('B. B')).toHaveLength(2);
    expect(screen.getByText('A. implements')).toBeInTheDocument();
    expect(screen.getByText('Not answered')).toBeInTheDocument();
    expect(screen.getByText('B. extends')).toBeInTheDocument();
    expect(screen.getByText('A. A')).toBeInTheDocument();
    expect(screen.getByText('Topic Performance')).toBeInTheDocument();
    expect(screen.getAllByText('OOP Concepts').find((element) => element.closest('.row'))?.closest('.row')).toHaveTextContent('67%');
  });

  it('marks correct and incorrect reviews with explicit status text', () => {
    renderDetails();

      const reviews = screen.getAllByRole('article');
      expect(reviews[0]).toHaveClass('correct');
      expect(reviews[1]).toHaveClass('incorrect');
      expect(within(reviews[0]).getByText('Correct', { exact: true })).toBeInTheDocument();
      expect(within(reviews[1]).getByText('Incorrect', { exact: true })).toBeInTheDocument();
  });

  it('omits topic performance when the attempt has no topic scores', () => {
    useLearnxData.mockReturnValue({ data: { ...data, attempts: [{ ...data.attempts[0], topicScores: [] }] }, error: null, refresh: vi.fn() });
    renderDetails();
    expect(screen.queryByText('Topic Performance')).not.toBeInTheDocument();
  });

  it('renders loading, not-found, and API error states safely', () => {
    useLearnxData.mockReturnValue({ data: null, error: null, refresh: vi.fn() });
    const loadingView = renderDetails();
    expect(screen.getByText('Loading quiz attempt...')).toBeInTheDocument();
    loadingView.unmount();

    useLearnxData.mockReturnValue({ data, error: null, refresh: vi.fn() });
    const notFoundView = renderDetails('missing');
      expect(screen.getAllByText('Quiz attempt not found')).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'Back to Quiz History' })).toBeInTheDocument();
    notFoundView.unmount();

    const refresh = vi.fn();
    useLearnxData.mockReturnValue({ data: null, error: new Error('offline'), refresh });
    renderDetails();
    expect(screen.getByText('Unable to connect to LearnX API')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('shows a retake action and navigates back into the existing quiz flow for the same topic', () => {
    renderDetails();

    const retakeButton = screen.getByRole('button', { name: 'Retake Quiz' });
    expect(retakeButton).toBeInTheDocument();

    fireEvent.click(retakeButton);
    expect(screen.getByText('Topic quiz route')).toBeInTheDocument();
  });

  it('uses the subject route for a subject quiz retake', () => {
    useLearnxData.mockReturnValue({
      data: { ...data, attempts: [{ ...data.attempts[0], id: 'subject-attempt', topicId: null, quizType: 'SUBJECT' }] },
      error: null,
      refresh: vi.fn(),
    });
    renderDetails('subject-attempt');

    fireEvent.click(screen.getByRole('button', { name: 'Retake Quiz' }));
    expect(screen.getByText('Subject quiz route')).toBeInTheDocument();
  });

  it('returns to Quiz History through the explicit back link', () => {
    renderDetails();
    const backLinks = screen.getAllByRole('link', { name: 'Back to Quiz History' });
    fireEvent.click(backLinks[0]);
    expect(screen.getByText('History page')).toBeInTheDocument();
  });

  it('prefers historical snapshot question and options over edited or deleted live questions', () => {
    useLearnxData.mockReturnValue({
      data: {
        ...data,
        questions: [
          {
            id: 'q1',
            subjectId: 'java',
            topicId: 'oop',
            question: 'EDITED live question text',
            options: ['Edited 1', 'Edited 2'],
            correctAnswer: 0,
          },
        ],
        attempts: [
          {
            ...data.attempts[0],
            id: 'snapshot-attempt',
            questionResults: [
              {
                questionId: 'q1',
                question: 'Original historical question 1?',
                options: ['Hist A', 'Hist B'],
                selectedAnswer: 1,
                correctAnswer: 1,
                correct: true,
              },
              {
                questionId: 'q-deleted',
                question: 'Deleted question preserved in snapshot?',
                options: ['Old Opt 1', 'Old Opt 2'],
                selectedAnswer: 0,
                correctAnswer: 0,
                correct: true,
              },
            ],
          },
        ],
      },
      error: null,
      refresh: vi.fn(),
    });

    renderDetails('snapshot-attempt');

    expect(screen.getByText('Question 1: Original historical question 1?')).toBeInTheDocument();
    expect(screen.getAllByText('B. Hist B')).toHaveLength(2);
    expect(screen.getByText('Question 2: Deleted question preserved in snapshot?')).toBeInTheDocument();
    expect(screen.getAllByText('A. Old Opt 1')).toHaveLength(2);
    expect(screen.queryByText(/EDITED live question text/)).not.toBeInTheDocument();
  });

  it('shows clear fallback without fabricating content for legacy attempts missing snapshots', () => {
    useLearnxData.mockReturnValue({
      data: {
        ...data,
        questions: [],
        attempts: [
          {
            ...data.attempts[0],
            id: 'legacy-attempt',
            questionResults: [
              {
                questionId: 'q-legacy-gone',
                question: null,
                options: null,
                selectedAnswer: 0,
                correctAnswer: 1,
                correct: false,
              },
            ],
          },
        ],
      },
      error: null,
      refresh: vi.fn(),
    });

    renderDetails('legacy-attempt');

    expect(screen.getByText('Question 1: Question q-legacy-gone (historical content unavailable)')).toBeInTheDocument();
  });
});
