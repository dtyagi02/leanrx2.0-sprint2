import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { Provider } from 'react-redux';
import { createStudentStore } from './store.js';
import {
  fetchStudentWorkspace,
  completeResourceThunk,
  completeTopicThunk,
  submitQuizAttemptThunk,
  resetStudentData,
} from './studentDataSlice.js';
import { useLearnxData } from '../useLearnxData.js';

vi.mock('@shared/services/graphqlService.js', () => ({
  graphqlService: { getStudentWorkspace: vi.fn() },
}));
vi.mock('@shared/services/enrollmentService.js', () => ({
  enrollmentService: { getMyEnrollments: vi.fn(), enroll: vi.fn() },
}));
vi.mock('@shared/services/progressService.js', () => ({
  progressService: {
    getAllProgress: vi.fn(),
    getAttempts: vi.fn(),
    completeResource: vi.fn(),
    completeTopic: vi.fn(),
    recordAttempt: vi.fn(),
  },
}));
vi.mock('@shared/services/analyticsService.js', () => ({
  analyticsService: { getMyAnalytics: vi.fn() },
}));

import { graphqlService } from '@shared/services/graphqlService.js';
import { progressService } from '@shared/services/progressService.js';
import { analyticsService } from '@shared/services/analyticsService.js';

const SUBJ_ID = '65f1a2b3c4d5e6f7a8b9c0d1';
const TOPIC_ID = '65f1a2b3c4d5e6f7a8b9c0d2';
const RES_ID = '65f1a2b3c4d5e6f7a8b9c0d3';
const QUESTION_ID = '65f1a2b3c4d5e6f7a8b9c0d4';

function buildWorkspacePayload(overrides = {}) {
  return {
    subjects: [{ id: SUBJ_ID, name: 'Java Programming' }],
    enrollments: [
      { id: 'enr-1', subjectId: SUBJ_ID, status: 'ENROLLED', completedTopicsCount: 0, totalTopicsCount: 1, progressPercent: 0 },
    ],
    topics: [{ id: TOPIC_ID, subjectId: SUBJ_ID, name: 'Java Basics', order: 1 }],
    questions: [{ id: QUESTION_ID, subjectId: SUBJ_ID, topicId: TOPIC_ID, question: 'Q?', options: ['A', 'B'] }],
    resources: [{ id: RES_ID, topicId: TOPIC_ID, title: 'Java Guide' }],
    progress: [
      { topicId: TOPIC_ID, subjectId: SUBJ_ID, completedResourceIds: [], completed: false },
    ],
    attempts: [],
    analytics: {
      enrollmentStats: { totalSubjectsEnrolled: 1, overallLearningProgress: 0 },
      quizStats: { totalQuizzesAttempted: 0, averageQuizScore: null },
    },
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  graphqlService.getStudentWorkspace.mockResolvedValue(buildWorkspacePayload());
  analyticsService.getMyAnalytics.mockResolvedValue(null);
});

describe('studentData Redux slice and useLearnxData', () => {
  it('fetches student workspace once via GraphQL and shares cached state across hook consumers', async () => {
    const store = createStudentStore();
    const wrapper = ({ children }) => <Provider store={store}>{children}</Provider>;

    const { result: first } = renderHook(() => useLearnxData(), { wrapper });
    expect(store.getState().studentData.status).toBe('loading');
    await waitFor(() => expect(first.current.data).not.toBeNull());

    const { result: second } = renderHook(() => useLearnxData(), { wrapper });
    expect(second.current.data.subjects).toHaveLength(1);
    expect(second.current.data.report.topics).toHaveLength(1);
    expect(graphqlService.getStudentWorkspace).toHaveBeenCalledTimes(1);
    expect(analyticsService.getMyAnalytics).not.toHaveBeenCalled();
  });

  it('exposes error state when GraphQL workspace fetch fails and supports analytics fallback', async () => {
    const err = new Error('GraphQL unavailable');
    err.status = 503;
    graphqlService.getStudentWorkspace.mockRejectedValueOnce(err);

    const store = createStudentStore();
    await store.dispatch(fetchStudentWorkspace());
    expect(store.getState().studentData).toEqual({
      data: null,
      status: 'failed',
      error: { message: 'GraphQL unavailable', status: 503 },
    });

    // Partial workspace omitting analytics falls back gracefully to analyticsService
    graphqlService.getStudentWorkspace.mockResolvedValueOnce(
      buildWorkspacePayload({ analytics: undefined }),
    );
    analyticsService.getMyAnalytics.mockResolvedValueOnce({
      enrollmentStats: { totalSubjectsEnrolled: 1, overallLearningProgress: 100 },
      quizStats: { totalQuizzesAttempted: 1, averageQuizScore: 90 },
    });

    await store.dispatch(fetchStudentWorkspace());
    expect(analyticsService.getMyAnalytics).toHaveBeenCalledTimes(1);
    expect(store.getState().studentData.status).toBe('succeeded');
    expect(store.getState().studentData.data.analytics.quizStats.averageQuizScore).toBe(90);
  });

  it('patches progress and enrollment immediately via REST thunks when completing resources and topics', async () => {
    const store = createStudentStore();
    await store.dispatch(fetchStudentWorkspace());

    progressService.completeResource.mockResolvedValue({
      topicProgress: { topicId: TOPIC_ID, subjectId: SUBJ_ID, completedResourceIds: [RES_ID], completed: false },
      subjectProgress: { subjectId: SUBJ_ID, status: 'IN_PROGRESS', completedTopicsCount: 0, totalTopicsCount: 1, progressPercent: 0 },
      enrollment: { id: 'enr-1', subjectId: SUBJ_ID, status: 'IN_PROGRESS', completedAt: null },
    });

    await store.dispatch(completeResourceThunk(RES_ID));
    let state = store.getState().studentData;
    expect(state.data.progress[0].completedResourceIds).toEqual([RES_ID]);
    expect(state.data.enrollments[0].status).toBe('IN_PROGRESS');

    progressService.completeTopic.mockResolvedValue({
      topicProgress: { topicId: TOPIC_ID, subjectId: SUBJ_ID, completedResourceIds: [RES_ID], completed: true },
      subjectProgress: { subjectId: SUBJ_ID, status: 'COMPLETED', completedTopicsCount: 1, totalTopicsCount: 1, progressPercent: 100 },
      enrollment: { id: 'enr-1', subjectId: SUBJ_ID, status: 'COMPLETED', completedAt: '2026-12-03T10:00:00Z' },
    });

    await store.dispatch(completeTopicThunk(TOPIC_ID));
    state = store.getState().studentData;
    expect(state.data.progress[0].completed).toBe(true);
    expect(state.data.enrollments[0].status).toBe('COMPLETED');
    expect(state.data.enrollments[0].progressPercent).toBe(100);
  });

  it('prepends server-graded quiz attempt via REST and clears state cleanly on resetStudentData', async () => {
    const store = createStudentStore();
    await store.dispatch(fetchStudentWorkspace());

    const gradedAttempt = {
      id: 'att-99',
      subjectId: SUBJ_ID,
      topicId: TOPIC_ID,
      quizType: 'TOPIC',
      score: 100,
      total: 1,
      date: new Date().toISOString(),
      topicScores: [{ topicId: TOPIC_ID, correct: 1, total: 1, score: 100 }],
      questionResults: [{ questionId: QUESTION_ID, subjectId: SUBJ_ID, topicId: TOPIC_ID, selectedAnswer: 0, correctAnswer: 0, correct: true }],
    };
    progressService.recordAttempt.mockResolvedValue(gradedAttempt);

    await act(async () => {
      await store.dispatch(submitQuizAttemptThunk({
        subjectId: SUBJ_ID,
        topicId: TOPIC_ID,
        quizType: 'TOPIC',
        questionResults: [{ questionId: QUESTION_ID, subjectId: SUBJ_ID, topicId: TOPIC_ID, selectedAnswer: 0 }],
      }));
    });

    expect(store.getState().studentData.data.attempts[0].id).toBe('att-99');
    expect(store.getState().studentData.data.report.strong).toHaveLength(1);

    store.dispatch(resetStudentData());
    expect(store.getState().studentData).toEqual({ data: null, status: 'idle', error: null });
  });
});
