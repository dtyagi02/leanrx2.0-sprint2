import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { subjectService } from './subjectService.js';
import { enrollmentService } from './enrollmentService.js';
import { progressService } from './progressService.js';
import { studentService } from './studentService.js';
import { analyticsService } from './analyticsService.js';

const OBJECT_ID_1 = '65f1a2b3c4d5e6f7a8b9c0d1';
const OBJECT_ID_2 = '65f1a2b3c4d5e6f7a8b9c0d2';
const OBJECT_ID_3 = '65f1a2b3c4d5e6f7a8b9c0d3';
const OBJECT_ID_4 = '65f1a2b3c4d5e6f7a8b9c0d4';

describe('shared LMS services', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    global.fetch = vi.fn();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('subjectService.search builds query params and handles paginated responses', async () => {
    global.fetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({
        items: [{ id: OBJECT_ID_1, name: 'Java', difficulty: 'Beginner' }],
        pagination: { page: 1, limit: 12, total: 1, totalPages: 1 },
      }),
    });

    const res = await subjectService.search({ q: 'Java', difficulty: 'Beginner', page: 1, limit: 12 });
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/subjects?q=Java&difficulty=Beginner&page=1&limit=12'),
      expect.objectContaining({ credentials: 'include' }),
    );
    expect(res.items[0].id).toBe(OBJECT_ID_1);
    expect(res.pagination.totalPages).toBe(1);
  });

  it('progressService.recordAttempt preserves string ObjectIds and omits authoritative score calculation', async () => {
    global.fetch.mockResolvedValue({
      ok: true,
      status: 201,
      json: () => Promise.resolve({
        id: OBJECT_ID_4,
        subjectId: OBJECT_ID_1,
        topicId: OBJECT_ID_2,
        quizType: 'TOPIC',
        score: 100,
        total: 1,
        questionResults: [{ questionId: OBJECT_ID_3, subjectId: OBJECT_ID_1, topicId: OBJECT_ID_2, selectedAnswer: 1, correctAnswer: 1, correct: true, explanation: 'Because X.' }],
      }),
    });

    const saved = await progressService.recordAttempt({
      subjectId: OBJECT_ID_1,
      topicId: OBJECT_ID_2,
      quizType: 'TOPIC',
      questionResults: [{ questionId: OBJECT_ID_3, subjectId: OBJECT_ID_1, topicId: OBJECT_ID_2, selectedAnswer: 1 }],
    });

    const sentBody = JSON.parse(global.fetch.mock.calls[0][1].body);
    expect(sentBody).toEqual({
      subjectId: OBJECT_ID_1,
      topicId: OBJECT_ID_2,
      quizType: 'TOPIC',
      questionResults: [{ questionId: OBJECT_ID_3, subjectId: OBJECT_ID_1, topicId: OBJECT_ID_2, selectedAnswer: 1 }],
    });
    expect(saved.score).toBe(100);
    expect(saved.questionResults[0].explanation).toBe('Because X.');
  });

  it('enrollmentService handles enrollment and check with string ObjectIds', async () => {
    global.fetch
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        json: () => Promise.resolve({ id: OBJECT_ID_4, studentId: OBJECT_ID_2, subjectId: OBJECT_ID_1, status: 'ENROLLED' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ enrolled: true, enrollment: { id: OBJECT_ID_4, subjectId: OBJECT_ID_1, status: 'ENROLLED' } }),
      });

    const created = await enrollmentService.enroll(OBJECT_ID_1);
    expect(created.id).toBe(OBJECT_ID_4);

    const status = await enrollmentService.check(OBJECT_ID_1);
    expect(status.enrolled).toBe(true);
    expect(status.enrollment.subjectId).toBe(OBJECT_ID_1);
  });

  it('analyticsService and studentService normalize backend responses', async () => {
    global.fetch
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: () => Promise.resolve({
          studentSummary: { id: OBJECT_ID_2, name: 'Student' },
          mastery: { topics: [{ topicId: OBJECT_ID_3, subjectId: OBJECT_ID_1, score: 80 }] },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: () => Promise.resolve({
          summary: { totalStudents: 2 },
          subjects: [{ subjectId: OBJECT_ID_1, name: 'Java' }],
          topics: [{ topicId: OBJECT_ID_3, subjectId: OBJECT_ID_1, name: 'OOP' }],
        }),
      });

    const analytics = await analyticsService.getMyAnalytics();
    expect(analytics.studentSummary.id).toBe(OBJECT_ID_2);
    expect(analytics.mastery.topics[0].topicId).toBe(OBJECT_ID_3);

    const reports = await studentService.getReports();
    expect(reports.subjects[0].subjectId).toBe(OBJECT_ID_1);
    expect(reports.topics[0].topicId).toBe(OBJECT_ID_3);
  });
});
