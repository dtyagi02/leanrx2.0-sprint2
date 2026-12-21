import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { SubjectsPage } from './SubjectsPage.jsx';
import { SubjectTopicsPage } from './SubjectTopicsPage.jsx';
import { TopicPage } from './TopicPage.jsx';

vi.mock('../useLearnxData.js', () => ({ useLearnxData: vi.fn() }));
vi.mock('@shared/services/enrollmentService.js', () => ({
  enrollmentService: { enroll: vi.fn() },
}));
vi.mock('@shared/services/subjectService.js', () => ({
  subjectService: { search: vi.fn() },
}));
vi.mock('@shared/services/progressService.js', () => ({
  progressService: {
    completeResource: vi.fn(),
    completeTopic: vi.fn(),
  },
}));
vi.mock('@shared/services/topicService.js', () => ({
  topicService: { getById: vi.fn() },
}));

import { useLearnxData } from '../useLearnxData.js';
import { enrollmentService } from '@shared/services/enrollmentService.js';
import { progressService } from '@shared/services/progressService.js';
import { topicService } from '@shared/services/topicService.js';

const SUBJ_ID = '65f1a2b3c4d5e6f7a8b9c0d1';
const SUBJ_2_ID = '65f1a2b3c4d5e6f7a8b9c0d2';
const TOPIC_ID = '65f1a2b3c4d5e6f7a8b9c0d3';
const RES_ID = '65f1a2b3c4d5e6f7a8b9c0d4';

const mockSubjects = [
  { id: SUBJ_ID, name: 'Java Programming', description: 'Core Java', difficulty: 'Beginner' },
  { id: SUBJ_2_ID, name: 'React', description: 'UI components', difficulty: 'Intermediate' },
];

beforeEach(() => {
  vi.clearAllMocks();
});

describe('Student enrollment and progress flows', () => {
  it('allows enrolling from SubjectsPage and shows progress for enrolled courses', async () => {
    const user = userEvent.setup();
    const refresh = vi.fn().mockResolvedValue();
    enrollmentService.enroll.mockResolvedValue({ id: 'enr-1', subjectId: SUBJ_2_ID, status: 'ENROLLED' });

    useLearnxData.mockReturnValue({
      data: {
        subjects: mockSubjects,
        enrollments: [
          {
            id: 'enr-0',
            subjectId: SUBJ_ID,
            status: 'IN_PROGRESS',
            progressPercent: 50,
            completedTopicsCount: 1,
            totalTopicsCount: 2,
          },
        ],
        topics: [],
        resources: [],
        progress: [],
        attempts: [],
        report: { topics: [] },
      },
      error: null,
      refresh,
    });

    render(
      <MemoryRouter>
        <SubjectsPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: 'Open Course' })).toHaveAttribute('href', `/student/subjects/${SUBJ_ID}`);
    expect(screen.getByText('In Progress · 50%')).toBeInTheDocument();

    const enrollButton = screen.getByRole('button', { name: 'Enroll' });
    await user.click(enrollButton);

    expect(enrollmentService.enroll).toHaveBeenCalledWith(SUBJ_2_ID);
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  });

  it('gates SubjectTopicsPage behind enrollment CTA when unenrolled', async () => {
    const user = userEvent.setup();
    const refresh = vi.fn().mockResolvedValue();
    enrollmentService.enroll.mockResolvedValue({ id: 'enr-1', subjectId: SUBJ_2_ID, status: 'ENROLLED' });

    useLearnxData.mockReturnValue({
      data: {
        subjects: mockSubjects,
        enrollments: [],
        topics: [],
        resources: [],
        progress: [],
        attempts: [],
        report: { topics: [] },
      },
      error: null,
      refresh,
    });

    render(
      <MemoryRouter initialEntries={[`/student/subjects/${SUBJ_2_ID}`]}>
        <Routes>
          <Route path="/student/subjects/:subjectId" element={<SubjectTopicsPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText(/Enroll in this subject to unlock its topics/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Enroll in React' }));
    expect(enrollmentService.enroll).toHaveBeenCalledWith(SUBJ_2_ID);
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it('completes resources and surfaces topic completion requirements on TopicPage', async () => {
    const user = userEvent.setup();
    const refresh = vi.fn().mockResolvedValue();
    progressService.completeResource.mockResolvedValue({});
    progressService.completeTopic.mockRejectedValue(new Error('Pass the topic quiz with at least 60% before completing'));

    useLearnxData.mockReturnValue({
      data: {
        subjects: mockSubjects,
        enrollments: [{ id: 'enr-1', subjectId: SUBJ_ID, status: 'IN_PROGRESS', progressPercent: 0 }],
        topics: [{ id: TOPIC_ID, subjectId: SUBJ_ID, name: 'OOP Concepts', order: 1 }],
        resources: [{ id: RES_ID, topicId: TOPIC_ID, title: 'OOP Guide', type: 'Article', estimatedMinutes: 10, url: 'https://learnx.test/oop' }],
        progress: [{ topicId: TOPIC_ID, completedResourceIds: [], completed: false }],
        attempts: [],
        report: {
          topics: [{ id: TOPIC_ID, subjectId: SUBJ_ID, name: 'OOP Concepts', order: 1, level: 'Not started', description: 'Core OOP' }],
        },
      },
      error: null,
      refresh,
    });

    render(
      <MemoryRouter initialEntries={[`/student/topics/${TOPIC_ID}`]}>
        <Routes>
          <Route path="/student/topics/:topicId" element={<TopicPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await user.click(screen.getByRole('button', { name: 'Mark Complete' }));
    expect(progressService.completeResource).toHaveBeenCalledWith(RES_ID);
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));

    await user.click(screen.getByRole('button', { name: 'Mark Topic Complete' }));
    expect(progressService.completeTopic).toHaveBeenCalledWith(TOPIC_ID);
    expect(await screen.findByRole('alert')).toHaveTextContent('Pass the topic quiz with at least 60% before completing');
  });

  it('shows enrollment required when direct topic access returns 403', async () => {
    const forbiddenErr = new Error('Enrollment is required');
    forbiddenErr.status = 403;
    topicService.getById.mockRejectedValue(forbiddenErr);

    useLearnxData.mockReturnValue({
      data: {
        subjects: mockSubjects,
        enrollments: [],
        topics: [],
        resources: [],
        progress: [],
        attempts: [],
        report: { topics: [] },
      },
      error: null,
      refresh: vi.fn(),
    });

    render(
      <MemoryRouter initialEntries={[`/student/topics/${TOPIC_ID}`]}>
        <Routes>
          <Route path="/student/topics/:topicId" element={<TopicPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { level: 2, name: 'Enrollment required' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse Subjects' })).toHaveAttribute('href', '/student/subjects');
  });
});
