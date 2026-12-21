import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { STUDENT_WORKSPACE_QUERY, graphqlService } from './graphqlService.js';

const SUBJ_ID = '65f1a2b3c4d5e6f7a8b9c0d1';
const USER_ID = '65f1a2b3c4d5e6f7a8b9c0d2';
const TOPIC_ID = '65f1a2b3c4d5e6f7a8b9c0d3';
const RES_ID = '65f1a2b3c4d5e6f7a8b9c0d4';
const QUESTION_ID = '65f1a2b3c4d5e6f7a8b9c0d5';
const ENR_ID = '65f1a2b3c4d5e6f7a8b9c0d6';
const ATTEMPT_ID = '65f1a2b3c4d5e6f7a8b9c0d7';

describe('graphqlService', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    global.fetch = vi.fn();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('sends one POST /api/graphql query with credentials and normalizes all workspace IDs', async () => {
    global.fetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({
          data: {
            studentWorkspace: {
              subjects: [{ id: SUBJ_ID, name: 'Java' }],
              enrollments: [
                {
                  id: ENR_ID,
                  studentId: USER_ID,
                  subjectId: SUBJ_ID,
                  status: 'ENROLLED',
                  subject: { id: SUBJ_ID, name: 'Java' },
                },
              ],
              topics: [{ id: TOPIC_ID, subjectId: SUBJ_ID, name: 'Basics', order: 1 }],
              questions: [{ id: QUESTION_ID, subjectId: SUBJ_ID, topicId: TOPIC_ID, question: 'Q?', options: ['A', 'B', 'C', 'D'] }],
              resources: [{ id: RES_ID, topicId: TOPIC_ID, title: 'Guide', url: 'https://learnx.test/guide' }],
              progress: [{ topicId: TOPIC_ID, subjectId: SUBJ_ID, enrollmentId: ENR_ID, completedResourceIds: [RES_ID], completed: false }],
              attempts: [
                {
                  id: ATTEMPT_ID,
                  studentId: USER_ID,
                  subjectId: SUBJ_ID,
                  topicId: TOPIC_ID,
                  quizType: 'TOPIC',
                  score: 100,
                  topicScores: [{ topicId: TOPIC_ID, correct: 1, total: 1, score: 100 }],
                  questionResults: [{ questionId: QUESTION_ID, subjectId: SUBJ_ID, topicId: TOPIC_ID, selectedAnswer: 0, correctAnswer: 0, correct: true }],
                },
              ],
              analytics: {
                studentSummary: { id: USER_ID, name: 'Ada', username: 'ada', role: 'STUDENT' },
                mastery: {
                  strongTopics: [{ id: TOPIC_ID, subjectId: SUBJ_ID, name: 'Basics', score: 100, level: 'Strong' }],
                  developingTopics: [],
                  weakTopics: [],
                  notStartedTopics: [],
                  reviewDueTopics: [],
                  topics: [{ id: TOPIC_ID, subjectId: SUBJ_ID, name: 'Basics', score: 100, level: 'Strong' }],
                  recommendations: [{ topicId: TOPIC_ID, subjectId: SUBJ_ID, name: 'Basics', level: 'Strong', priorityScore: 1, reasons: [] }],
                  recommendedTopic: null,
                },
              },
            },
          },
        }),
    });

    const workspace = await graphqlService.getStudentWorkspace();

    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringMatching(/\/graphql$/),
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
        headers: expect.objectContaining({ 'Content-Type': 'application/json' }),
      }),
    );

    expect(workspace.subjects[0].id).toBe(SUBJ_ID);
    expect(workspace.enrollments[0].studentId).toBe(USER_ID);
    expect(workspace.progress[0].completedResourceIds).toEqual([RES_ID]);
    expect(workspace.attempts[0].questionResults[0].questionId).toBe(QUESTION_ID);
    expect(workspace.attempts[0].questionResults[0].question).toBeNull();
    expect(workspace.attempts[0].questionResults[0].options).toBeNull();
    expect(workspace.analytics.studentSummary.id).toBe(USER_ID);
  });

  it('requests and preserves historical snapshot question and options on attempts.questionResults', async () => {
    const qrSection = STUDENT_WORKSPACE_QUERY.match(/questionResults\s*\{[^}]*\}/)?.[0] || '';
    expect(qrSection).toMatch(/\bquestion\b/);
    expect(qrSection).toMatch(/\boptions\b/);

    global.fetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({
          data: {
            studentWorkspace: {
              subjects: [],
              enrollments: [],
              topics: [],
              questions: [],
              resources: [],
              progress: [],
              attempts: [
                {
                  id: ATTEMPT_ID,
                  studentId: USER_ID,
                  subjectId: SUBJ_ID,
                  topicId: TOPIC_ID,
                  quizType: 'TOPIC',
                  score: 100,
                  topicScores: [],
                  questionResults: [
                    {
                      questionId: QUESTION_ID,
                      subjectId: SUBJ_ID,
                      topicId: TOPIC_ID,
                      question: 'Snapshot prompt?',
                      options: ['Alpha', 'Beta'],
                      selectedAnswer: 1,
                      correctAnswer: 1,
                      correct: true,
                    },
                  ],
                },
              ],
              analytics: null,
            },
          },
        }),
    });

    const workspace = await graphqlService.getStudentWorkspace();
    expect(workspace.attempts[0].questionResults[0]).toMatchObject({
      questionId: QUESTION_ID,
      question: 'Snapshot prompt?',
      options: ['Alpha', 'Beta'],
    });
  });

  it('never requests correctAnswer or explanation on StudentQuestion fields', () => {
    const questionsSection = STUDENT_WORKSPACE_QUERY.match(/questions\s*\{[^}]*\}/)?.[0] || '';
    expect(questionsSection).not.toMatch(/correctAnswer/);
    expect(questionsSection).not.toMatch(/explanation/);
  });

  it('preserves analytics fallback when only studentWorkspace.analytics returns a GraphQL error', async () => {
    global.fetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({
          data: {
            studentWorkspace: {
              subjects: [{ id: SUBJ_ID, name: 'Java' }],
              enrollments: [],
              topics: [],
              questions: [],
              resources: [],
              progress: [],
              attempts: [],
              analytics: null,
            },
          },
          errors: [
            {
              message: 'Analytics unavailable',
              path: ['studentWorkspace', 'analytics'],
            },
          ],
        }),
    });

    const workspace = await graphqlService.getStudentWorkspace();
    expect(workspace.subjects).toHaveLength(1);
    expect(workspace.analytics).toBeUndefined();
  });

  it('throws and dispatches learnx:unauthorized on GraphQL UNAUTHENTICATED errors', async () => {
    const listener = vi.fn();
    window.addEventListener('learnx:unauthorized', listener);

    global.fetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({
          data: null,
          errors: [
            {
              message: 'Authentication required',
              extensions: { code: 'UNAUTHENTICATED', http: { status: 401 } },
            },
          ],
        }),
    });

    await expect(graphqlService.getStudentWorkspace()).rejects.toMatchObject({
      message: 'Authentication required',
      status: 401,
    });
    expect(listener).toHaveBeenCalledTimes(1);

    window.removeEventListener('learnx:unauthorized', listener);
  });
});

