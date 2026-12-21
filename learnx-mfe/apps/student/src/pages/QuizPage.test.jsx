import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within, act, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { QuizPage } from './QuizPage.jsx';

// useLearnxData and progressService both live behind the network boundary
// (they call the LearnX Express/MongoDB backend). Mocking them here lets these tests
// exercise real QuizPage behavior - filtering, answer selection, submission,
// and rendering server-graded results - without a live backend.
vi.mock('../useLearnxData.js', () => ({ useLearnxData: vi.fn() }));
vi.mock('@shared/services/progressService.js', () => ({
  progressService: { recordAttempt: vi.fn() },
}));

import { useLearnxData } from '../useLearnxData.js';
import { progressService } from '@shared/services/progressService.js';

// Two Java topics, four questions across them - mirrors the shape used in
// the assignment's own regression scenarios (Java Basics / OOP / Collections).
const topics = [
  { id: 'topic-basics', subjectId: 'subj-java', name: 'Java Basics' },
  { id: 'topic-oop', subjectId: 'subj-java', name: 'OOP' },
  { id: 'topic-collections', subjectId: 'subj-java', name: 'Collections' },
];

const questions = [
  { id: 'q1', subjectId: 'subj-java', topicId: 'topic-basics', question: 'Q1', options: ['A', 'B'] },
  { id: 'q2', subjectId: 'subj-java', topicId: 'topic-basics', question: 'Q2', options: ['A', 'B'] },
  { id: 'q3', subjectId: 'subj-java', topicId: 'topic-oop', question: 'Q3', options: ['A', 'B'] },
  { id: 'q4', subjectId: 'subj-java', topicId: 'topic-collections', question: 'Q4', options: ['A', 'B'] },
];

function mockData() {
  useLearnxData.mockReturnValue({
    data: { subjects: [], topics, questions, resources: [], attempts: [] },
    error: null,
    refresh: vi.fn(),
  });
}

function renderTopicQuiz(topicId) {
  return render(
    <MemoryRouter initialEntries={[`/quiz/${topicId}`]}>
      <Routes>
        <Route path="/quiz/:topicId" element={<QuizPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

function renderSubjectQuiz(subjectId) {
  return render(
    <MemoryRouter initialEntries={[`/quiz/subject/${subjectId}`]}>
      <Routes>
        <Route path="/quiz/subject/:subjectId" element={<QuizPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockData();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('QuizPage - topic quiz (TEST 1)', () => {
  it('only includes questions belonging to the selected topic', () => {
    renderTopicQuiz('topic-basics');
    // Java Basics has 2 questions -> the counter should read "1 of 2", not 4.
    expect(screen.getByText('Question 1 of 2')).toBeInTheDocument();
  });
});

describe('QuizPage - subject quiz (TEST 2 & 3)', () => {
  it('includes questions from every topic in the subject, with no topic filter applied', () => {
    renderSubjectQuiz('subj-java');
    // All 4 questions across Basics/OOP/Collections should be included.
    expect(screen.getByText('Question 1 of 4')).toBeInTheDocument();
  });

  it('submits selected answers without client grading and renders server-graded results (TEST 3)', async () => {
    const user = userEvent.setup();
    progressService.recordAttempt.mockResolvedValue({
      id: 'attempt-1',
      subjectId: 'subj-java',
      topicId: null,
      quizType: 'SUBJECT',
      score: 100,
      total: 4,
      questionResults: [
        { questionId: 'q1', subjectId: 'subj-java', topicId: 'topic-basics', selectedAnswer: 0, correctAnswer: 0, correct: true, explanation: 'Exp 1' },
        { questionId: 'q2', subjectId: 'subj-java', topicId: 'topic-basics', selectedAnswer: 1, correctAnswer: 1, correct: true, explanation: 'Exp 2' },
        { questionId: 'q3', subjectId: 'subj-java', topicId: 'topic-oop', selectedAnswer: 0, correctAnswer: 0, correct: true, explanation: 'Exp 3' },
        { questionId: 'q4', subjectId: 'subj-java', topicId: 'topic-collections', selectedAnswer: 1, correctAnswer: 1, correct: true, explanation: 'Exp 4' },
      ],
    });
    renderSubjectQuiz('subj-java');

    const selectedOptionIndexes = [0, 1, 0, 1];
    for (let i = 0; i < questions.length; i += 1) {
      const options = screen.getAllByRole('radio');
      await user.click(options[selectedOptionIndexes[i]]);
      const isLast = i === questions.length - 1;
      await user.click(screen.getByRole('button', { name: isLast ? 'Submit quiz' : 'Next' }));
    }
    await user.click(screen.getByRole('button', { name: 'Submit and view results' }));

    expect(progressService.recordAttempt).toHaveBeenCalledTimes(1);
    const attempt = progressService.recordAttempt.mock.calls[0][0];

    expect(attempt.score).toBeUndefined();
    expect(attempt.topicScores).toBeUndefined();
    expect(attempt.quizType).toBe('SUBJECT');
    expect(attempt.topicId).toBeNull();

    // Every question sends its questionId, subjectId, topicId, and selectedAnswer.
    expect(attempt.questionResults).toEqual([
      { questionId: 'q1', subjectId: 'subj-java', topicId: 'topic-basics', selectedAnswer: 0 },
      { questionId: 'q2', subjectId: 'subj-java', topicId: 'topic-basics', selectedAnswer: 1 },
      { questionId: 'q3', subjectId: 'subj-java', topicId: 'topic-oop', selectedAnswer: 0 },
      { questionId: 'q4', subjectId: 'subj-java', topicId: 'topic-collections', selectedAnswer: 1 },
    ]);

    expect(await screen.findByText('100%')).toBeInTheDocument();
    expect(screen.getByText('Exp 1')).toBeInTheDocument();
  });
});

describe('QuizPage - answer selection and server-graded results', () => {
  it('submits selected answers for topic quizzes and displays server correct/incorrect feedback', async () => {
    const user = userEvent.setup();
    progressService.recordAttempt.mockResolvedValue({
      id: 'attempt-topic-1',
      subjectId: 'subj-java',
      topicId: 'topic-basics',
      quizType: 'TOPIC',
      score: 50,
      total: 2,
      questionResults: [
        { questionId: 'q1', subjectId: 'subj-java', topicId: 'topic-basics', selectedAnswer: 1, correctAnswer: 0, correct: false, explanation: 'A is right' },
        { questionId: 'q2', subjectId: 'subj-java', topicId: 'topic-basics', selectedAnswer: 1, correctAnswer: 1, correct: true, explanation: 'B is right' },
      ],
    });
    renderTopicQuiz('topic-basics');

    await user.click(screen.getAllByRole('radio')[1]);
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getAllByRole('radio')[1]);
    await user.click(screen.getByRole('button', { name: 'Submit quiz' }));
    await user.click(screen.getByRole('button', { name: 'Submit and view results' }));

    const attempt = progressService.recordAttempt.mock.calls[0][0];
    expect(attempt).toEqual({
      subjectId: 'subj-java',
      topicId: 'topic-basics',
      quizType: 'TOPIC',
      questionResults: [
        { questionId: 'q1', subjectId: 'subj-java', topicId: 'topic-basics', selectedAnswer: 1 },
        { questionId: 'q2', subjectId: 'subj-java', topicId: 'topic-basics', selectedAnswer: 1 },
      ],
    });

    expect(await screen.findByText('50%')).toBeInTheDocument();
    expect(screen.getByText('A is right')).toBeInTheDocument();
    expect(screen.getByText('B is right')).toBeInTheDocument();
  });

  it('shows a confirmation dialog before submitting, and lets the student keep reviewing', async () => {
    const user = userEvent.setup();
    renderTopicQuiz('topic-basics');

    await user.click(screen.getAllByRole('radio')[0]);
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getAllByRole('radio')[0]);
    await user.click(screen.getByRole('button', { name: 'Submit quiz' }));

    const dialog = screen.getByRole('dialog', { name: 'Submit your quiz?' });
    expect(dialog).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Continue reviewing' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(progressService.recordAttempt).not.toHaveBeenCalled();
  });

  it('shows an empty state instead of a broken quiz when there are no questions for the topic', () => {
    renderTopicQuiz('topic-with-no-questions');
    expect(screen.getByText('No questions available')).toBeInTheDocument();
  });
});

describe('QuizPage - timer', () => {
  it('displays the configured starting duration', () => {
    vi.useFakeTimers();
    renderSubjectQuiz('subj-java');

    expect(screen.getByRole('timer')).toHaveTextContent('Time: 04:00');
  });

  it('counts down without resetting when navigating or selecting an answer', async () => {
    vi.useFakeTimers();
    renderSubjectQuiz('subj-java');

    await act(async () => { vi.advanceTimersByTime(5_000); });
    expect(screen.getByRole('timer')).toHaveTextContent('Time: 03:55');

    fireEvent.click(screen.getAllByRole('radio')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('timer')).toHaveTextContent('Time: 03:55');

    await act(async () => { vi.advanceTimersByTime(1_000); });
    expect(screen.getByRole('timer')).toHaveTextContent('Time: 03:54');
  });

  it('shows a warning state during the final two minutes', async () => {
    vi.useFakeTimers();
    renderSubjectQuiz('subj-java');

    await act(async () => { vi.advanceTimersByTime(2 * 60 * 1_000); });
    expect(screen.getByRole('timer')).toHaveClass('warning');
    expect(screen.getByRole('timer')).toHaveTextContent('Time: 02:00');
  });

  it('automatically submits once when the timer reaches zero', async () => {
    vi.useFakeTimers();
    progressService.recordAttempt.mockResolvedValue({});
    renderTopicQuiz('topic-basics');

    await act(async () => { vi.advanceTimersByTime(2 * 60 * 1_000); });
    await act(async () => { await Promise.resolve(); });

    expect(progressService.recordAttempt).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await act(async () => { vi.advanceTimersByTime(5_000); });
    expect(progressService.recordAttempt).toHaveBeenCalledTimes(1);
  });

  it('keeps manual submission working and stops the timer after submission starts', async () => {
    vi.useFakeTimers();
    progressService.recordAttempt.mockResolvedValue({});
    renderTopicQuiz('topic-basics');

    fireEvent.click(screen.getAllByRole('radio')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getAllByRole('radio')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Submit quiz' }));
    fireEvent.click(screen.getByRole('button', { name: 'Submit and view results' }));
    expect(progressService.recordAttempt).toHaveBeenCalledTimes(1);

    await act(async () => { vi.advanceTimersByTime(5_000); });
    expect(progressService.recordAttempt).toHaveBeenCalledTimes(1);
  });

  it('stops the timer when the quiz unmounts', async () => {
    vi.useFakeTimers();
    const { unmount } = renderTopicQuiz('topic-basics');
    unmount();

    await act(async () => { vi.advanceTimersByTime(10_000); });
    expect(progressService.recordAttempt).not.toHaveBeenCalled();
  });
});
