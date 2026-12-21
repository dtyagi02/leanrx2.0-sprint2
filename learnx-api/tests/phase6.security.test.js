import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { createApp } from '../src/app.js';
import { closePgPool } from '../src/config/postgres.js';
import { ROLES } from '../src/modules/identity/identity.constants.js';
import { allocateTransitionalMongoId } from '../src/utils/pgRepositoryUtils.js';
import {
  createPgQuestion,
  createPgResource,
  createPgSubject,
  createPgTopic,
} from './helpers/pgCurriculumTestHelper.js';
import { clearPgUsers, createPgUser } from './helpers/pgIdentityTestHelper.js';

const TEST_ORIGIN = 'http://localhost:5000';

let app;

async function createUser({ username, name, password = 'Password@123', role = ROLES.STUDENT }) {
  const passwordHash = await bcrypt.hash(password, 10);
  return createPgUser({ username, name, passwordHash, role });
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

describe('Phase 6 Security, IDOR, Session Revocation & Edge Case Audit', () => {
  beforeAll(() => {
    app = createApp({ allowedOrigins: [TEST_ORIGIN] });
  });

  afterAll(async () => {
    await closePgPool();
  });

  beforeEach(async () => {
    await clearPgUsers();
  });

  it('invalidates JWT token server-side on logout so replayed cookies are rejected with 401', async () => {
    await createUser({ username: 'student_logout', name: 'Logout Tester' });
    const capturedCookie = await loginCookie('student_logout');

    const beforeLogout = await request(app)
      .get('/api/auth/me')
      .set('Cookie', capturedCookie);
    expect(beforeLogout.status).toBe(200);

    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', capturedCookie);
    expect(logoutRes.status).toBe(204);

    // Replaying the old captured cookie after logout must fail cleanly with 401
    const replayRes = await request(app)
      .get('/api/auth/me')
      .set('Cookie', capturedCookie);
    expect(replayRes.status).toBe(401);
  });

  it('prevents IDOR across students for enrollments, progress, lessons, questions, and quiz attempts', async () => {
    const studentA = await createUser({ username: 'student_a', name: 'Student A' });
    const studentB = await createUser({ username: 'student_b', name: 'Student B' });

    const subject = await createPgSubject({ name: 'Security Subject', description: 'Sec', difficulty: 'Beginner' });
    const topic = await createPgTopic({ subjectId: subject.id, name: 'Topic Sec', description: 'Desc', order: 1 });
    const question = await createPgQuestion({
      subjectId: subject.id,
      topicId: topic.id,
      question: 'What is least privilege?',
      options: ['Grant minimal access', 'Grant all access', 'Disable auth', 'Expose secrets'],
      correctAnswer: 0,
      explanation: 'Least privilege restricts permissions to what is required.',
      difficulty: 'Easy',
    });
    const resource = await createPgResource({
      topicId: topic.id,
      title: 'OWASP Cheat Sheet',
      type: 'Article',
      url: 'https://learnx.test/owasp',
      estimatedMinutes: 10,
    });

    const cookieA = await loginCookie('student_a');
    const cookieB = await loginCookie('student_b');

    // Student A enrolls and completes a quiz
    const enrollRes = await request(app)
      .post('/api/enrollments')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', cookieA)
      .send({ subjectId: subject.id });
    expect(enrollRes.status).toBe(201);
    const enrollmentAId = enrollRes.body.id;

    const quizRes = await request(app)
      .post('/api/quiz-attempts')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', cookieA)
      .send({
        subjectId: subject.id,
        topicId: topic.id,
        quizType: 'TOPIC',
        questionResults: [{ questionId: question.id, subjectId: subject.id, topicId: topic.id, selectedAnswer: 0 }],
      });
    expect(quizRes.status).toBe(201);
    const attemptAId = quizRes.body.id;

    // Student B attempts to access Student A's enrollment, enrollment progress, and quiz attempt
    const idorEnrollment = await request(app)
      .get(`/api/enrollments/${enrollmentAId}`)
      .set('Cookie', cookieB);
    expect(idorEnrollment.status).toBe(403);

    const idorProgress = await request(app)
      .get(`/api/progress/enrollments/${enrollmentAId}`)
      .set('Cookie', cookieB);
    expect(idorProgress.status).toBe(403);

    const idorAttempt = await request(app)
      .get(`/api/quiz-attempts/${attemptAId}`)
      .set('Cookie', cookieB);
    expect([403, 404]).toContain(idorAttempt.status);

    // Student B is not enrolled and cannot access subject topics, questions, resources, or progress updates
    const unenrolledTopics = await request(app)
      .get(`/api/topics?subjectId=${subject.id}`)
      .set('Cookie', cookieB);
    expect(unenrolledTopics.status).toBe(403);

    const unenrolledTopic = await request(app)
      .get(`/api/topics/${topic.id}`)
      .set('Cookie', cookieB);
    expect(unenrolledTopic.status).toBe(403);

    const unenrolledQuestion = await request(app)
      .get(`/api/questions/${question.id}`)
      .set('Cookie', cookieB);
    expect(unenrolledQuestion.status).toBe(403);

    const unenrolledResourceComplete = await request(app)
      .post(`/api/progress/resources/${resource.id}/complete`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', cookieB);
    expect(unenrolledResourceComplete.status).toBe(403);

    // Sanity check Student A is isolated and still succeeds
    const ownAttempt = await request(app)
      .get(`/api/quiz-attempts/${attemptAId}`)
      .set('Cookie', cookieA);
    expect(ownAttempt.status).toBe(200);
    expect(String(ownAttempt.body.studentId)).toBe(studentA.id);
    expect(String(studentB._id)).not.toBe(studentA.id);
  });

  it('rejects malformed ObjectIds with 400 and enforces ADMIN RBAC across admin endpoints', async () => {
    await createUser({ username: 'rbac_student', name: 'RBAC Student' });
    const cookieStudent = await loginCookie('rbac_student');

    for (const badPath of [
      '/api/subjects/not-an-object-id',
      '/api/topics/bad-id',
      '/api/questions/bad-id',
      '/api/resources/bad-id',
      '/api/enrollments/bad-id',
      '/api/progress/subjects/bad-id',
      '/api/quiz-attempts/bad-id',
    ]) {
      const res = await request(app).get(badPath).set('Cookie', cookieStudent);
      expect(res.status).toBe(400);
    }

    const adminEndpoints = [
      ['get', '/api/admin/students'],
      ['get', '/api/admin/students/metrics'],
      ['get', '/api/admin/reports'],
      ['get', '/api/admin/quiz-attempts'],
      ['post', '/api/subjects'],
      ['delete', `/api/subjects/${allocateTransitionalMongoId()}`],
    ];
    for (const [method, url] of adminEndpoints) {
      const res = await request(app)[method](url)
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', cookieStudent)
        .send({ name: 'Unauthorized', description: 'Nope' });
      expect(res.status).toBe(403);
    }
  });

  it('blocks NoSQL operator injection keys in body and enforces strict role-assignment on registration', async () => {
    const regRes = await request(app)
      .post('/api/auth/register')
      .set('Origin', TEST_ORIGIN)
      .send({
        name: 'Hacker',
        username: 'role_escalation_test',
        password: 'Password@123',
        role: 'ADMIN',
        blocked: false,
      });
    expect(regRes.status).toBe(201);
    expect(regRes.body.role).toBe('STUDENT');

    const loginInjection = await request(app)
      .post('/api/auth/login')
      .set('Origin', TEST_ORIGIN)
      .send({
        username: { $ne: null },
        password: { $ne: '' },
      });
    expect(loginInjection.status).toBe(400);
  });
});
