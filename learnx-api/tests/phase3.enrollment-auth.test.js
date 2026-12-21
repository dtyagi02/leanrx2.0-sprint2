import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { closePgPool } from '../src/config/postgres.js';
import { ROLES } from '../src/modules/identity/identity.constants.js';
import { enrollmentRepository } from '../src/modules/enrollments/enrollment.repository.js';
import { subjectRepository } from '../src/modules/subjects/subject.repository.js';
import { allocateTransitionalMongoId } from '../src/utils/pgRepositoryUtils.js';
import { createAuthenticatedAgent } from './helpers/authTestHelper.js';
import { clearPgUsers, updatePgUserByExternalId } from './helpers/pgIdentityTestHelper.js';

describe('Phase 3: Enrollment APIs, Duplicate Prevention & Content Access Authorization', () => {
  let app;
  let adminAgent;
  let studentAAgent;
  let studentAUser;
  let studentBAgent;
  let studentBUser;

  beforeAll(() => {
    app = createApp();
  });

  beforeEach(async () => {
    await clearPgUsers();

    ({ agent: adminAgent } = await createAuthenticatedAgent(app, {
      username: 'p3_admin',
      role: ROLES.ADMIN,
      name: 'Admin',
    }));
    ({ agent: studentAAgent, user: studentAUser } = await createAuthenticatedAgent(app, {
      username: 'student_a',
      role: ROLES.STUDENT,
      name: 'Student A',
    }));
    ({ agent: studentBAgent, user: studentBUser } = await createAuthenticatedAgent(app, {
      username: 'student_b',
      role: ROLES.STUDENT,
      name: 'Student B',
    }));
  });

  afterAll(async () => {
    await closePgPool();
  });

  describe('Enrollment CRUD & Validation', () => {
    it('enrolls authenticated student, ignores client-supplied studentId, and exposes dashboard metadata', async () => {
      const sub = (await adminAgent.post('/api/subjects').send({ name: 'Java Programming', difficulty: 'Beginner' })).body;

      // Attempt to pass another student's ID in body -> server must ignore and bind to authenticated studentAUser
      const enrollRes = await studentAAgent.post('/api/enrollments').send({
        subjectId: sub.id,
        studentId: studentBUser.id,
      });

      expect(enrollRes.status).toBe(201);
      expect(enrollRes.body).toMatchObject({
        studentId: studentAUser.id,
        subjectId: sub.id,
        status: 'ENROLLED',
        progressPercent: 0,
        completedTopicsCount: 0,
        totalTopicsCount: 0,
      });
      expect(enrollRes.body.subject.name).toBe('Java Programming');

      const myList = await studentAAgent.get('/api/enrollments/me');
      expect(myList.status).toBe(200);
      expect(myList.body).toHaveLength(1);
      expect(myList.body[0].id).toBe(enrollRes.body.id);

      const checkEnrolled = await studentAAgent.get(`/api/enrollments/check/${sub.id}`);
      expect(checkEnrolled.status).toBe(200);
      expect(checkEnrolled.body.enrolled).toBe(true);
      expect(checkEnrolled.body.enrollment.id).toBe(enrollRes.body.id);

      const checkOtherStudent = await studentBAgent.get(`/api/enrollments/check/${sub.id}`);
      expect(checkOtherStudent.status).toBe(200);
      expect(checkOtherStudent.body).toEqual({ enrolled: false, enrollment: null });
    });

    it('prevents duplicate enrollment at both API and PostgreSQL unique constraint levels', async () => {
      const sub = (await adminAgent.post('/api/subjects').send({ name: 'Python' })).body;

      expect((await studentAAgent.post('/api/enrollments').send({ subjectId: sub.id })).status).toBe(201);

      const dupApiRes = await studentAAgent.post('/api/enrollments').send({ subjectId: sub.id });
      expect(dupApiRes.status).toBe(409);
      expect(dupApiRes.body.message).toMatch(/already enrolled/i);

      // Direct DB-level unique constraint verification in PostgreSQL
      const pgSubject = await subjectRepository.findByLegacyMongoId(sub.id);
      await expect(
        enrollmentRepository.createEnrollment({
          studentId: studentAUser.pgId,
          subjectId: pgSubject.id,
        })
      ).rejects.toMatchObject({ status: 409 });
    });

    it('rejects invalid Subject IDs, nonexistent Subjects, ADMIN enrollment attempts, blocked users, and cross-student enrollment reads', async () => {
      const sub = (await adminAgent.post('/api/subjects').send({ name: 'SQL' })).body;

      // Invalid / nonexistent subject
      expect((await studentAAgent.post('/api/enrollments').send({ subjectId: 'bad-id' })).status).toBe(400);
      expect(
        (await studentAAgent.post('/api/enrollments').send({ subjectId: allocateTransitionalMongoId() })).status
      ).toBe(404);

      // ADMIN cannot enroll or call student enrollment endpoints
      expect((await adminAgent.post('/api/enrollments').send({ subjectId: sub.id })).status).toBe(403);
      expect((await adminAgent.get('/api/enrollments/me')).status).toBe(403);
      expect((await adminAgent.get(`/api/enrollments/check/${sub.id}`)).status).toBe(403);

      // Student A enrolls; Student B cannot read Student A's enrollment by ID
      const enrollA = await studentAAgent.post('/api/enrollments').send({ subjectId: sub.id });
      expect((await studentAAgent.get(`/api/enrollments/${enrollA.body.id}`)).status).toBe(200);
      expect((await studentBAgent.get(`/api/enrollments/${enrollA.body.id}`)).status).toBe(403);

      // Blocked user cannot enroll
      await updatePgUserByExternalId(studentBUser.id, { blocked: true });
      const blockedRes = await studentBAgent.post('/api/enrollments').send({ subjectId: sub.id });
      expect(blockedRes.status).toBe(403);
      expect(blockedRes.body.message).toBe('access denied from the admin');
    });

    it('allows ADMIN to inspect students enrolled in a Subject without exposing passwordHash', async () => {
      const sub = (await adminAgent.post('/api/subjects').send({ name: 'React' })).body;
      await studentAAgent.post('/api/enrollments').send({ subjectId: sub.id });

      expect((await studentAAgent.get(`/api/admin/subjects/${sub.id}/enrollments`)).status).toBe(403);

      const adminRes = await adminAgent.get(`/api/admin/subjects/${sub.id}/enrollments`);
      expect(adminRes.status).toBe(200);
      expect(adminRes.body).toHaveLength(1);
      expect(adminRes.body[0]).toMatchObject({
        studentId: studentAUser.id,
        subjectId: sub.id,
        status: 'ENROLLED',
        progressPercent: 0,
        student: {
          id: studentAUser.id,
          username: 'student_a',
          name: 'Student A',
          role: 'STUDENT',
          blocked: false,
        },
      });
      expect(adminRes.text).not.toContain('passwordHash');
      expect(adminRes.text).not.toContain('tokenVersion');
    });
  });

  describe('Enrollment-Based Content Access Authorization', () => {
    it('keeps public subject catalog open while gating Topics, Questions, Resources, and Progress behind active enrollment', async () => {
      const subA = (await adminAgent.post('/api/subjects').send({ name: 'Subject A' })).body;
      const subB = (await adminAgent.post('/api/subjects').send({ name: 'Subject B' })).body;

      const topicA = (await adminAgent.post('/api/topics').send({ subjectId: subA.id, name: 'Topic A1' })).body;
      const topicB = (await adminAgent.post('/api/topics').send({ subjectId: subB.id, name: 'Topic B1' })).body;

      const qA = (
        await adminAgent.post('/api/questions').send({
          subjectId: subA.id,
          topicId: topicA.id,
          question: 'Question A?',
          options: ['1', '2', '3', '4'],
          correctAnswer: 0,
          explanation: 'Secret A',
        })
      ).body;
      const qB = (
        await adminAgent.post('/api/questions').send({
          subjectId: subB.id,
          topicId: topicB.id,
          question: 'Question B?',
          options: ['1', '2', '3', '4'],
          correctAnswer: 1,
          explanation: 'Secret B',
        })
      ).body;

      const resA = (
        await adminAgent.post('/api/resources').send({
          topicId: topicA.id,
          title: 'Resource A',
          type: 'Article',
          url: 'https://example.com/a',
        })
      ).body;
      const resB = (
        await adminAgent.post('/api/resources').send({
          topicId: topicB.id,
          title: 'Resource B',
          type: 'Article',
          url: 'https://example.com/b',
        })
      ).body;

      // Public catalog works without login or enrollment and never leaks protected children
      const pubList = await request(app).get('/api/subjects');
      expect(pubList.status).toBe(200);
      expect(pubList.body).toHaveLength(2);
      expect(pubList.body[0].topics).toBeUndefined();
      expect((await request(app).get(`/api/subjects/${subA.id}`)).status).toBe(200);

      // Student A (enrolled in NOTHING) gets 403 on all targeted protected endpoints and [] on unfiltered lists
      expect((await studentAAgent.get(`/api/topics?subjectId=${subA.id}`)).status).toBe(403);
      expect((await studentAAgent.get(`/api/topics/${topicA.id}`)).status).toBe(403);
      expect((await studentAAgent.get(`/api/questions?topicId=${topicA.id}`)).status).toBe(403);
      expect((await studentAAgent.get(`/api/questions/${qA.id}`)).status).toBe(403);
      expect((await studentAAgent.get(`/api/resources?topicId=${topicA.id}`)).status).toBe(403);
      expect((await studentAAgent.get(`/api/resources/${resA.id}`)).status).toBe(403);
      expect((await studentAAgent.get(`/api/progress/subjects/${subA.id}`)).status).toBe(403);

      expect((await studentAAgent.get('/api/topics')).body).toEqual([]);
      expect((await studentAAgent.get('/api/questions')).body).toEqual([]);
      expect((await studentAAgent.get('/api/resources')).body).toEqual([]);

      // Student A enrolls in Subject A ONLY
      expect((await studentAAgent.post('/api/enrollments').send({ subjectId: subA.id })).status).toBe(201);

      // Student A CAN now access Subject A content (questions still sanitized)
      expect((await studentAAgent.get(`/api/topics?subjectId=${subA.id}`)).body).toHaveLength(1);
      expect((await studentAAgent.get(`/api/topics/${topicA.id}`)).status).toBe(200);

      const qARes = await studentAAgent.get(`/api/questions?topicId=${topicA.id}`);
      expect(qARes.status).toBe(200);
      expect(qARes.body).toHaveLength(1);
      expect(qARes.body[0].correctAnswer).toBeUndefined();
      expect(qARes.body[0].explanation).toBeUndefined();

      expect((await studentAAgent.get(`/api/questions/${qA.id}`)).status).toBe(200);
      expect((await studentAAgent.get(`/api/resources?topicId=${topicA.id}`)).body).toHaveLength(1);
      expect((await studentAAgent.get(`/api/resources/${resA.id}`)).status).toBe(200);

      // Unfiltered lists for Student A return ONLY Subject A items (never Subject B)
      expect((await studentAAgent.get('/api/topics')).body.map((t) => t.id)).toEqual([topicA.id]);
      expect((await studentAAgent.get('/api/questions')).body.map((q) => q.id)).toEqual([qA.id]);
      expect((await studentAAgent.get('/api/resources')).body.map((r) => r.id)).toEqual([resA.id]);

      // Student A STILL receives 403 for Subject B content
      expect((await studentAAgent.get(`/api/topics?subjectId=${subB.id}`)).status).toBe(403);
      expect((await studentAAgent.get(`/api/topics/${topicB.id}`)).status).toBe(403);
      expect((await studentAAgent.get(`/api/questions?topicId=${topicB.id}`)).status).toBe(403);
      expect((await studentAAgent.get(`/api/questions/${qB.id}`)).status).toBe(403);
      expect((await studentAAgent.get(`/api/resources?topicId=${topicB.id}`)).status).toBe(403);
      expect((await studentAAgent.get(`/api/resources/${resB.id}`)).status).toBe(403);

      // ADMIN bypasses enrollment restrictions across both subjects and receives answer keys
      expect((await adminAgent.get(`/api/topics/${topicB.id}`)).status).toBe(200);
      const adminQB = await adminAgent.get(`/api/questions/${qB.id}`);
      expect(adminQB.status).toBe(200);
      expect(adminQB.body.correctAnswer).toBe(1);
      expect((await adminAgent.get(`/api/resources/${resB.id}`)).status).toBe(200);

      // Invalid ObjectIds and nonexistent references return 400 / 404
      expect((await studentAAgent.get('/api/topics/bad-id')).status).toBe(400);
      expect((await studentAAgent.get(`/api/topics/${allocateTransitionalMongoId()}`)).status).toBe(404);
      expect((await studentAAgent.get('/api/resources/bad-id')).status).toBe(400);
      expect((await studentAAgent.get(`/api/resources/${allocateTransitionalMongoId()}`)).status).toBe(404);
    });
  });
});
