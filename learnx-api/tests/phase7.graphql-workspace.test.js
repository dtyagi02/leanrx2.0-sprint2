import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { createApp } from '../src/app.js';
import { closePgPool } from '../src/config/postgres.js';
import { ROLES } from '../src/modules/identity/identity.constants.js';
import { enrollmentRepository } from '../src/modules/enrollments/enrollment.repository.js';
import { topicRepository } from '../src/modules/topics/topic.repository.js';
import {
  createPgQuestion,
  createPgResource,
  createPgSubject,
  createPgTopic,
} from './helpers/pgCurriculumTestHelper.js';
import {
  clearPgUsers,
  createPgUser,
  updatePgUserByExternalId,
} from './helpers/pgIdentityTestHelper.js';

const TEST_ORIGIN = 'http://localhost:5001';

const FULL_WORKSPACE_QUERY = `
  query StudentWorkspace {
    studentWorkspace {
      subjects {
        id
        name
        description
        image
        difficulty
      }
      enrollments {
        id
        studentId
        subjectId
        status
        enrolledAt
        completedAt
        totalTopicsCount
        completedTopicsCount
        progressPercent
        subject {
          id
          name
        }
      }
      topics {
        id
        subjectId
        name
        description
        order
        difficulty
        estimatedMinutes
        prerequisites
      }
      questions {
        id
        subjectId
        topicId
        question
        options
        difficulty
      }
      resources {
        id
        topicId
        title
        description
        type
        url
        estimatedMinutes
      }
      progress {
        topicId
        subjectId
        enrollmentId
        name
        order
        completed
        completedAt
        lastAccessedAt
        completedResourceIds
        completedResourcesCount
        totalResourcesCount
        allResourcesCompleted
        questionCount
        bestQuizScore
        lastQuizScore
        quizPassed
        canComplete
      }
      attempts {
        id
        studentId
        subjectId
        topicId
        quizType
        score
        percentage
        total
        correctCount
        incorrectCount
        date
        topicScores {
          topicId
          correct
          total
          score
        }
        questionResults {
          questionId
          subjectId
          topicId
          selectedAnswer
          correctAnswer
          correct
          explanation
        }
      }
      analytics {
        studentSummary {
          id
          name
          username
          role
          subjects
          attempts
          accuracy
          latestScore
          blocked
        }
        enrollmentStats {
          totalSubjectsEnrolled
          completedSubjects
          inProgressSubjects
          overallLearningProgress
          completedTopicsCount
          totalTopicsCount
        }
        quizStats {
          totalQuizzesAttempted
          averageQuizScore
          bestQuizPerformance
          latestScore
        }
        mastery {
          strongTopics { id subjectId name score level }
          developingTopics { id subjectId name score level }
          weakTopics { id subjectId name score level }
          notStartedTopics { id subjectId name score level }
          reviewDueTopics { id subjectId name score level isReviewDue reviewDueAt }
          topics { id subjectId name score level }
          recommendations { topicId subjectId name level priorityScore reasons }
          recommendedTopic { id subjectId name score level priorityScore }
        }
      }
    }
  }
`;

let app;

async function createUser({ username, name, password = 'Password@123', role = ROLES.STUDENT, blocked = false }) {
  const passwordHash = await bcrypt.hash(password, 10);
  return createPgUser({ username, name, passwordHash, role, blocked });
}

async function loginCookie(username, password = 'Password@123') {
  const res = await request(app)
    .post('/api/auth/login')
    .set('Origin', TEST_ORIGIN)
    .send({ username, password });
  expect(res.status).toBe(200);
  const cookies = res.headers['set-cookie'] || [];
  const tokenCookie = cookies.find((c) => c.startsWith('learnx_token='));
  expect(tokenCookie).toBeTruthy();
  return tokenCookie.split(';')[0];
}

async function seedCurriculumAndStudents() {
  const studentA = await createUser({ username: 'gql_student_a', name: 'Student A' });
  const studentB = await createUser({ username: 'gql_student_b', name: 'Student B' });
  const admin = await createUser({ username: 'gql_admin', name: 'Admin', role: ROLES.ADMIN });

  const java = await createPgSubject({
    name: 'Java Fundamentals',
    description: 'Core Java',
    difficulty: 'Beginner',
  });
  const python = await createPgSubject({
    name: 'Python Foundations',
    description: 'Unenrolled Subject',
    difficulty: 'Intermediate',
  });

  const javaTopic = await createPgTopic({
    subjectId: java.id,
    name: 'OOP Basics',
    description: 'Classes and Objects',
    order: 1,
    estimatedMinutes: 20,
  });
  const pythonTopic = await createPgTopic({
    subjectId: python.id,
    name: 'Python Syntax',
    description: 'Variables and Loops',
    order: 1,
    estimatedMinutes: 15,
  });

  const javaResource = await createPgResource({
    topicId: javaTopic.id,
    title: 'Java OOP Guide',
    type: 'Article',
    url: 'https://learnx.test/java-oop',
    estimatedMinutes: 10,
  });
  const pythonResource = await createPgResource({
    topicId: pythonTopic.id,
    title: 'Python Guide',
    type: 'Article',
    url: 'https://learnx.test/python-guide',
    estimatedMinutes: 10,
  });

  const javaQuestion = await createPgQuestion({
    subjectId: java.id,
    topicId: javaTopic.id,
    question: 'Which keyword creates an object in Java?',
    options: ['new', 'make', 'create', 'init'],
    correctAnswer: 0,
    explanation: 'The new keyword instantiates classes in Java.',
    difficulty: 'Easy',
  });
  const pythonQuestion = await createPgQuestion({
    subjectId: python.id,
    topicId: pythonTopic.id,
    question: 'Which keyword defines a function in Python?',
    options: ['func', 'def', 'fn', 'function'],
    correctAnswer: 1,
    explanation: 'Python functions are defined using def.',
    difficulty: 'Easy',
  });

  return {
    studentA,
    studentB,
    admin,
    java,
    python,
    javaTopic,
    pythonTopic,
    javaResource,
    pythonResource,
    javaQuestion,
    pythonQuestion,
  };
}

describe('Phase 7: Selective GraphQL Integration (POST /api/graphql)', () => {
  beforeAll(() => {
    app = createApp({ allowedOrigins: [TEST_ORIGIN] });
  });

  afterAll(async () => {
    await closePgPool();
  });

  beforeEach(async () => {
    vi.restoreAllMocks();
    await clearPgUsers();
  });

  it('allows an authenticated STUDENT to fetch the full workspace in one GraphQL request with enrollment scoping and REST actions intact', async () => {
    const seed = await seedCurriculumAndStudents();
    const cookieA = await loginCookie('gql_student_a');
    const cookieB = await loginCookie('gql_student_b');

    // Student A enrolls in Java only; Student B enrolls in Python only (via existing REST endpoints)
    const enrollA = await request(app)
      .post('/api/enrollments')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', cookieA)
      .send({ subjectId: seed.java.id });
    expect(enrollA.status).toBe(201);

    const enrollB = await request(app)
      .post('/api/enrollments')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', cookieB)
      .send({ subjectId: seed.python.id });
    expect(enrollB.status).toBe(201);

    // Student A completes Java resource and passes Java quiz via REST (verifies REST transactions & grading)
    const resComplete = await request(app)
      .post(`/api/progress/resources/${seed.javaResource.id}/complete`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', cookieA);
    expect(resComplete.status).toBe(200);
    expect(resComplete.body.enrollment.status).toBe('IN_PROGRESS');

    const quizRes = await request(app)
      .post('/api/quiz-attempts')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', cookieA)
      .send({
        subjectId: seed.java.id,
        topicId: seed.javaTopic.id,
        quizType: 'TOPIC',
        questionResults: [
          {
            questionId: seed.javaQuestion.id,
            subjectId: seed.java.id,
            topicId: seed.javaTopic.id,
            selectedAnswer: 0,
          },
        ],
      });
    expect(quizRes.status).toBe(201);
    expect(quizRes.body.score).toBe(100);

    // Student B also takes a Python quiz so we can verify zero cross-student data leakage
    const quizResB = await request(app)
      .post('/api/quiz-attempts')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', cookieB)
      .send({
        subjectId: seed.python.id,
        topicId: seed.pythonTopic.id,
        quizType: 'TOPIC',
        questionResults: [
          {
            questionId: seed.pythonQuestion.id,
            subjectId: seed.python.id,
            topicId: seed.pythonTopic.id,
            selectedAnswer: 0,
          },
        ],
      });
    expect(quizResB.status).toBe(201);

    // Spy on enrollmentRepository.getEnrolledSubjectsForStudent to verify per-request loader deduplication
    const enrolledSubjectsLoaderSpy = vi.spyOn(enrollmentRepository, 'getEnrolledSubjectsForStudent');

    const gqlRes = await request(app)
      .post('/api/graphql')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', cookieA)
      .send({ query: FULL_WORKSPACE_QUERY });

    expect(gqlRes.status).toBe(200);
    expect(gqlRes.body.errors).toBeUndefined();

    const ws = gqlRes.body.data.studentWorkspace;
    expect(ws.subjects.map((s) => s.id)).toEqual([seed.java.id, seed.python.id]);

    // Enrollment-gated content: only Java topics, questions, resources, and progress appear for Student A
    expect(ws.enrollments).toHaveLength(1);
    expect(ws.enrollments[0].studentId).toBe(seed.studentA.id);
    expect(ws.enrollments[0].subjectId).toBe(seed.java.id);
    expect(ws.enrollments[0].status).toBe('COMPLETED');
    expect(ws.enrollments[0].progressPercent).toBe(100);
    expect(new Date(ws.enrollments[0].enrolledAt).toISOString()).toBe(ws.enrollments[0].enrolledAt);

    expect(ws.topics.map((t) => t.id)).toEqual([seed.javaTopic.id]);
    expect(ws.resources.map((r) => r.id)).toEqual([seed.javaResource.id]);
    expect(ws.questions).toHaveLength(1);
    expect(ws.questions[0].id).toBe(seed.javaQuestion.id);
    expect(ws.questions[0].correctAnswer).toBeUndefined();
    expect(ws.questions[0].explanation).toBeUndefined();

    expect(ws.progress).toHaveLength(1);
    expect(ws.progress[0]).toMatchObject({
      topicId: seed.javaTopic.id,
      subjectId: seed.java.id,
      completed: true,
      bestQuizScore: 100,
      quizPassed: true,
    });

    // Only Student A's attempt is returned
    expect(ws.attempts).toHaveLength(1);
    expect(ws.attempts[0].studentId).toBe(seed.studentA.id);
    expect(ws.attempts[0].score).toBe(100);
    expect(ws.attempts[0].questionResults[0].correct).toBe(true);

    // Analytics match Student A only
    expect(ws.analytics.studentSummary.id).toBe(seed.studentA.id);
    expect(ws.analytics.enrollmentStats.totalSubjectsEnrolled).toBe(1);
    expect(ws.analytics.quizStats.totalQuizzesAttempted).toBe(1);
    expect(ws.analytics.mastery.strongTopics).toHaveLength(1);

    // Confirm getEnrolledSubjectIds did not fire 3 separate queries for topics/questions/resources
    expect(enrolledSubjectsLoaderSpy).toHaveBeenCalledTimes(1);
  });

  it('supports selective field fetching without querying unneeded collections', async () => {
    await seedCurriculumAndStudents();
    const cookieA = await loginCookie('gql_student_a');

    const enrollmentFindSpy = vi.spyOn(enrollmentRepository, 'findByStudentId');
    const topicFindSpy = vi.spyOn(topicRepository, 'list');

    const res = await request(app)
      .post('/api/graphql')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', cookieA)
      .send({
        query: `
          query SubjectsOnly {
            studentWorkspace {
              subjects {
                id
                name
              }
            }
          }
        `,
      });

    expect(res.status).toBe(200);
    expect(res.body.errors).toBeUndefined();
    expect(res.body.data.studentWorkspace.subjects).toHaveLength(2);
    expect(Object.keys(res.body.data.studentWorkspace)).toEqual(['subjects']);
    expect(enrollmentFindSpy).not.toHaveBeenCalled();
    expect(topicFindSpy).not.toHaveBeenCalled();
  });

  it('rejects unauthenticated, revoked (logged-out), blocked, and ADMIN requests', async () => {
    const seed = await seedCurriculumAndStudents();
    const studentCookie = await loginCookie('gql_student_a');
    const adminCookie = await loginCookie('gql_admin');

    // 1. Unauthenticated
    const unauth = await request(app)
      .post('/api/graphql')
      .set('Origin', TEST_ORIGIN)
      .send({ query: '{ studentWorkspace { subjects { id } } }' });
    expect(unauth.status).toBe(401);

    // 2. ADMIN role must be rejected on student-only workspace
    const adminAttempt = await request(app)
      .post('/api/graphql')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({ query: '{ studentWorkspace { subjects { id } } }' });
    expect(adminAttempt.status).toBe(403);
    expect(adminAttempt.body.message).toBe('Insufficient permissions');

    // 3. Blocked student must be rejected immediately even with existing cookie
    await updatePgUserByExternalId(seed.studentA.id, { blocked: true });
    const blockedAttempt = await request(app)
      .post('/api/graphql')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', studentCookie)
      .send({ query: '{ studentWorkspace { subjects { id } } }' });
    expect(blockedAttempt.status).toBe(403);
    expect(blockedAttempt.body.message).toBe('access denied from the admin');

    // 4. Logged-out (tokenVersion bumped) cookie must be rejected with 401
    await updatePgUserByExternalId(seed.studentA.id, { blocked: false });
    const freshCookie = await loginCookie('gql_student_a');
    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', freshCookie);
    expect(logoutRes.status).toBe(204);

    const replayAfterLogout = await request(app)
      .post('/api/graphql')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', freshCookie)
      .send({ query: '{ studentWorkspace { subjects { id } } }' });
    expect(replayAfterLogout.status).toBe(401);
  });

  it('enforces CSRF origin protection on cookie-authenticated GraphQL POST requests', async () => {
    await seedCurriculumAndStudents();
    const cookieA = await loginCookie('gql_student_a');

    const crossOrigin = await request(app)
      .post('/api/graphql')
      .set('Origin', 'https://evil.example.com')
      .set('Cookie', cookieA)
      .send({ query: '{ studentWorkspace { subjects { id } } }' });

    expect(crossOrigin.status).toBe(403);
    expect(crossOrigin.body.message).toBe('Cross-origin request blocked');
  });

  it('rejects queries requesting correctAnswer/explanation, client studentId args, mutations, invalid syntax, and excessive depth/aliases', async () => {
    const seed = await seedCurriculumAndStudents();
    const cookieA = await loginCookie('gql_student_a');

    // 1. Cannot query sensitive question fields
    const sensitiveFieldRes = await request(app)
      .post('/api/graphql')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', cookieA)
      .send({
        query: '{ studentWorkspace { questions { id correctAnswer explanation } } }',
      });
    expect(sensitiveFieldRes.status).toBe(400);
    expect(sensitiveFieldRes.body.errors?.[0]?.extensions?.code).toBe('GRAPHQL_VALIDATION_FAILED');

    // 2. Cannot supply arbitrary studentId argument
    const studentIdArgRes = await request(app)
      .post('/api/graphql')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', cookieA)
      .send({
        query: `{ studentWorkspace(studentId: "${seed.studentB.id}") { subjects { id } } }`,
      });
    expect(studentIdArgRes.status).toBe(400);
    expect(studentIdArgRes.body.errors?.[0]?.extensions?.code).toBe('GRAPHQL_VALIDATION_FAILED');

    // 3. Mutations are disabled (read-only schema) & invalid syntax returns 400
    const mutationRes = await request(app)
      .post('/api/graphql')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', cookieA)
      .send({ query: 'mutation { updateSubject { id } }' });
    expect(mutationRes.status).toBe(400);
    expect(mutationRes.body.errors?.[0]?.extensions?.code).toBe('GRAPHQL_VALIDATION_FAILED');

    const syntaxErrorRes = await request(app)
      .post('/api/graphql')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', cookieA)
      .send({ query: '{ studentWorkspace {' });
    expect(syntaxErrorRes.status).toBe(400);
    expect(syntaxErrorRes.body.errors?.[0]?.extensions?.code).toBe('GRAPHQL_PARSE_FAILED');

    // 4. Depth limit rejection (> 7 levels)
    const deepFragmentRes = await request(app)
      .post('/api/graphql')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', cookieA)
      .send({
        query: `
          query TooDeep {
            studentWorkspace {
              analytics {
                mastery {
                  topics {
                    recommendedResource {
                      id
                    }
                    trend {
                      label
                    }
                  }
                }
              }
            }
          }
        `,
      });
    // Depth 6 succeeds; verify 8-level introspection nesting fails depth check
    expect(deepFragmentRes.status).toBe(200);

    const overlyDeepRes = await request(app)
      .post('/api/graphql')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', cookieA)
      .send({
        query: `
          query ExcessiveDepth {
            __schema {
              types {
                fields {
                  type {
                    ofType {
                      ofType {
                        ofType {
                          name
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        `,
      });
    expect(overlyDeepRes.status).toBe(400);
    expect(overlyDeepRes.body.errors?.[0]?.message).toMatch(/maximum allowed depth/i);

    // 5. Alias flooding protection (> 40 aliases) & complexity protection (> 1000 complexity)
    const aliases = Array.from({ length: 45 }, (_, idx) => `s${idx}: subjects { id }`).join('\n');
    const aliasFloodRes = await request(app)
      .post('/api/graphql')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', cookieA)
      .send({ query: `{ studentWorkspace { ${aliases} } }` });
    expect(aliasFloodRes.status).toBe(400);
    expect(aliasFloodRes.body.errors?.[0]?.message).toMatch(/maximum allowed aliases/i);

    const heavyAliases = Array.from(
      { length: 30 },
      (_, idx) => `a${idx}: analytics { mastery { topics { id subjectId name description order difficulty estimatedMinutes prerequisites score correct total level lastAssessedDate isReviewDue reviewDueAt priorityScore reasons trend { trend label direction symbol } history { score correct total date attemptId } priorityBreakdown { masteryGap prerequisiteImpact performanceTrend recency curriculumSequence } } } }`
    ).join('\n');
    const complexityRes = await request(app)
      .post('/api/graphql')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', cookieA)
      .send({ query: `{ studentWorkspace { ${heavyAliases} } }` });
    expect(complexityRes.status).toBe(400);
    expect(complexityRes.body.errors?.[0]?.message).toMatch(/maximum allowed complexity/i);
  });

  it('keeps existing REST curriculum, enrollment, and admin endpoints working alongside GraphQL', async () => {
    const seed = await seedCurriculumAndStudents();
    const adminCookie = await loginCookie('gql_admin');
    const studentCookie = await loginCookie('gql_student_a');

    // Public REST catalog
    const subjectsRes = await request(app).get('/api/subjects');
    expect(subjectsRes.status).toBe(200);
    expect(subjectsRes.body).toHaveLength(2);

    // Admin REST write + question projection check
    const createdSubject = await request(app)
      .post('/api/subjects')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({ name: 'Algorithms', description: 'Graphs & DP', difficulty: 'Advanced' });
    expect(createdSubject.status).toBe(201);

    // Student REST enrollment check
    const checkUnenrolled = await request(app)
      .get(`/api/enrollments/check/${seed.java.id}`)
      .set('Cookie', studentCookie);
    expect(checkUnenrolled.status).toBe(200);
    expect(checkUnenrolled.body.enrolled).toBe(false);
  });
});
