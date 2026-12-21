import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { StudentsPage } from './StudentsPage.jsx';
import { StudentDetailPage } from './StudentDetailPage.jsx';
import { StudentAttemptDetailsPage } from './StudentAttemptDetailsPage.jsx';
import { ReportsPage } from './ReportsPage.jsx';

vi.mock('@shared/services/studentService.js', () => ({
  studentService: {
    getAll: vi.fn(),
    getById: vi.fn(),
    getAttempts: vi.fn(),
    getAttempt: vi.fn(),
    setBlocked: vi.fn(),
    getReports: vi.fn(),
  },
}));
vi.mock('@shared/services/subjectService.js', () => ({
  subjectService: { getAll: vi.fn() },
}));
vi.mock('@shared/services/topicService.js', () => ({
  topicService: { getAll: vi.fn() },
}));
vi.mock('@shared/services/questionService.js', () => ({
  questionService: { getAll: vi.fn() },
}));

import { studentService } from '@shared/services/studentService.js';
import { subjectService } from '@shared/services/subjectService.js';
import { topicService } from '@shared/services/topicService.js';
import { questionService } from '@shared/services/questionService.js';

const STUDENT_ID = '65f1a2b3c4d5e6f7a8b9c0d1';
const SUBJECT_ID = '65f1a2b3c4d5e6f7a8b9c0d2';
const TOPIC_ID = '65f1a2b3c4d5e6f7a8b9c0d3';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('Admin oversight and reporting pages', () => {
  it('toggles student block/unblock immediately on StudentsPage', async () => {
    const user = userEvent.setup();
    studentService.getAll.mockResolvedValue([
      { id: STUDENT_ID, name: 'Demo Student', username: 'student', role: 'STUDENT', subjects: [], attempts: 2, accuracy: 85, blocked: false },
    ]);
    studentService.setBlocked.mockResolvedValue({ id: STUDENT_ID, blocked: true });

    render(
      <MemoryRouter>
        <StudentsPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Demo Student')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Block' }));

    expect(studentService.setBlocked).toHaveBeenCalledWith(STUDENT_ID, false);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Unblock' })).toBeInTheDocument());
    expect(screen.getByText('Blocked')).toBeInTheDocument();
  });

  it('displays enrollments, progress, and quiz history on StudentDetailPage', async () => {
    studentService.getById.mockResolvedValue({
      id: STUDENT_ID,
      name: 'Demo Student',
      username: 'student',
      role: 'STUDENT',
      attempts: 1,
      accuracy: 80,
      blocked: false,
      enrollmentStats: { overallLearningProgress: 50 },
      enrollments: [
        {
          id: 'enr-1',
          subjectId: SUBJECT_ID,
          status: 'IN_PROGRESS',
          progressPercent: 50,
          completedTopicsCount: 1,
          totalTopicsCount: 2,
          subject: { id: SUBJECT_ID, name: 'Java Programming' },
        },
      ],
    });
    studentService.getAttempts.mockResolvedValue([
      { id: 'att-1', subjectId: SUBJECT_ID, topicId: TOPIC_ID, quizType: 'TOPIC', score: 80, total: 5, date: '2026-10-01T10:00:00Z', questionResults: [{ correct: true }] },
    ]);
    subjectService.getAll.mockResolvedValue([{ id: SUBJECT_ID, name: 'Java Programming' }]);
    topicService.getAll.mockResolvedValue([{ id: TOPIC_ID, subjectId: SUBJECT_ID, name: 'OOP Basics' }]);

    render(
      <MemoryRouter initialEntries={[`/admin/students/${STUDENT_ID}`]}>
        <Routes>
          <Route path="/admin/students/:studentId" element={<StudentDetailPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: 'Demo Student' })).toBeInTheDocument();
    expect(screen.getByText('1 of 2 topics completed (50%)')).toBeInTheDocument();
    expect(screen.getAllByText('80%').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('OOP Basics')).toBeInTheDocument();
  });

  it('renders live platform metrics, subject enrollment performance, and topic weaknesses on ReportsPage', async () => {
    studentService.getReports.mockResolvedValue({
      summary: {
        totalStudents: 4,
        activeStudents: 3,
        totalEnrollments: 6,
        completedEnrollments: 2,
        totalAttempts: 10,
        averageAccuracy: 74,
      },
      subjects: [
        { subjectId: SUBJECT_ID, name: 'Java Programming', difficulty: 'Beginner', enrolledCount: 4, completedCount: 2, attemptCount: 6, averageScore: 78 },
      ],
      topics: [
        { topicId: TOPIC_ID, subjectId: SUBJECT_ID, name: 'Collections', attemptCount: 4, averageScore: 52, needsAttentionCount: 3 },
      ],
    });

    render(
      <MemoryRouter>
        <ReportsPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Java Programming')).toBeInTheDocument();
    expect(screen.getByText('Collections')).toBeInTheDocument();
    expect(screen.getByText('74%')).toBeInTheDocument();
    expect(screen.getByText('52% avg')).toBeInTheDocument();
    expect(screen.getByText(/3 below 60%/)).toBeInTheDocument();
  });

  it('prefers historical snapshot question and options on StudentAttemptDetailsPage', async () => {
    studentService.getById.mockResolvedValue({ id: STUDENT_ID, name: 'Demo Student' });
    studentService.getAttempt.mockResolvedValue({
      id: 'att-hist-1',
      subjectId: SUBJECT_ID,
      topicId: TOPIC_ID,
      quizType: 'TOPIC',
      score: 50,
      total: 2,
      date: '2026-10-01T10:00:00Z',
      questionResults: [
        {
          questionId: 'q-live-edited',
          question: 'Snapshot question before edit?',
          options: ['Original A', 'Original B'],
          selectedAnswer: 0,
          correctAnswer: 0,
          correct: true,
        },
        {
          questionId: 'q-legacy-missing',
          question: null,
          options: null,
          selectedAnswer: 1,
          correctAnswer: 0,
          correct: false,
        },
      ],
    });
    subjectService.getAll.mockResolvedValue([{ id: SUBJECT_ID, name: 'Java Programming' }]);
    topicService.getAll.mockResolvedValue([{ id: TOPIC_ID, subjectId: SUBJECT_ID, name: 'OOP Basics' }]);
    questionService.getAll.mockResolvedValue([
      {
        id: 'q-live-edited',
        subjectId: SUBJECT_ID,
        topicId: TOPIC_ID,
        question: 'Mutated live question text',
        options: ['Mutated 1', 'Mutated 2'],
      },
    ]);

    render(
      <MemoryRouter initialEntries={[`/admin/students/${STUDENT_ID}/attempts/att-hist-1`]}>
        <Routes>
          <Route path="/admin/students/:studentId/attempts/:attemptId" element={<StudentAttemptDetailsPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText('Question 1: Snapshot question before edit?')).toBeInTheDocument();
    expect(screen.getAllByText('A. Original A')).toHaveLength(2);
    expect(screen.queryByText(/Mutated live question text/)).not.toBeInTheDocument();
    expect(screen.getByText('Question 2: Question q-legacy-missing (historical content unavailable)')).toBeInTheDocument();
  });
});
