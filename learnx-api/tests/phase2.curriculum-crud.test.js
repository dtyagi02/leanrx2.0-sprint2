import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { closePgPool } from '../src/config/postgres.js';
import { ROLES } from '../src/modules/identity/identity.constants.js';
import { subjectRepository } from '../src/modules/subjects/subject.repository.js';
import { topicRepository } from '../src/modules/topics/topic.repository.js';
import { seedCurriculum } from '../src/seed/curriculumSeeder.js';
import { allocateTransitionalMongoId } from '../src/utils/pgRepositoryUtils.js';
import { createAuthenticatedAgent } from './helpers/authTestHelper.js';
import { clearPgUsers } from './helpers/pgIdentityTestHelper.js';

describe('Phase 2: Curriculum Domain, Search, Pagination, Relationships & Question Security', () => {
  let app;
  let adminAgent;
  let studentAgent;

  beforeAll(() => {
    app = createApp();
  });

  beforeEach(async () => {
    await clearPgUsers();

    ({ agent: adminAgent } = await createAuthenticatedAgent(app, {
      username: 'admin_test',
      role: ROLES.ADMIN,
      name: 'Admin User',
    }));
    ({ agent: studentAgent } = await createAuthenticatedAgent(app, {
      username: 'student_test',
      role: ROLES.STUDENT,
      name: 'Student User',
    }));
  });

  afterAll(async () => {
    await closePgPool();
  });

  describe('Subject CRUD, Search, Filtering, Pagination & RBAC', () => {
    it('supports admin create, public read, and admin update while keeping catalog isolated', async () => {
      const createRes = await adminAgent.post('/api/subjects').send({
        name: 'Java Programming',
        description: 'Object-oriented Java fundamentals',
        difficulty: 'Beginner',
        image: 'https://example.com/java.png',
      });

      expect(createRes.status).toBe(201);
      expect(createRes.body).toMatchObject({
        name: 'Java Programming',
        description: 'Object-oriented Java fundamentals',
        difficulty: 'Beginner',
        image: 'https://example.com/java.png',
      });
      expect(typeof createRes.body.id).toBe('string');
      expect(createRes.body._id).toBeUndefined();

      const listRes = await request(app).get('/api/subjects');
      expect(listRes.status).toBe(200);
      expect(listRes.body).toHaveLength(1);
      expect(listRes.body[0].topics).toBeUndefined();
      expect(listRes.body[0].questions).toBeUndefined();

      const getRes = await request(app).get(`/api/subjects/${createRes.body.id}`);
      expect(getRes.status).toBe(200);
      expect(getRes.body.id).toBe(createRes.body.id);

      const updateRes = await adminAgent.put(`/api/subjects/${createRes.body.id}`).send({
        name: 'Java Programming',
        description: 'Updated Java description',
        difficulty: 'Intermediate',
        image: '',
      });
      expect(updateRes.status).toBe(200);
      expect(updateRes.body.description).toBe('Updated Java description');
      expect(updateRes.body.difficulty).toBe('Intermediate');
      expect(updateRes.body.image).toBeNull();
    });

    it('enforces admin-only writes on Subjects and rejects duplicate names, invalid ObjectIds, and unsafe URLs', async () => {
      const created = await adminAgent.post('/api/subjects').send({ name: 'Algorithms' });
      const subjectId = created.body.id;

      // Unauthenticated and Student write rejections
      expect((await request(app).post('/api/subjects').send({ name: 'Blocked' })).status).toBe(401);
      expect((await studentAgent.post('/api/subjects').send({ name: 'Blocked' })).status).toBe(403);
      expect((await studentAgent.put(`/api/subjects/${subjectId}`).send({ name: 'Hacked' })).status).toBe(403);
      expect((await studentAgent.delete(`/api/subjects/${subjectId}`)).status).toBe(403);

      // Duplicate name (case-insensitive)
      const dupRes = await adminAgent.post('/api/subjects').send({ name: 'algorithms' });
      expect(dupRes.status).toBe(409);

      // Invalid ObjectId
      expect((await request(app).get('/api/subjects/not-valid-id')).status).toBe(400);
      expect((await request(app).get(`/api/subjects/${allocateTransitionalMongoId()}`)).status).toBe(404);

      // Validation errors (missing name, unsafe javascript: image URL)
      const invalidRes = await adminAgent.post('/api/subjects').send({
        name: '',
        image: 'javascript:alert(1)',
        difficulty: 'Expert',
      });
      expect(invalidRes.status).toBe(400);
      expect(invalidRes.body.fieldErrors).toHaveProperty('name');
      expect(invalidRes.body.fieldErrors).toHaveProperty('image');
      expect(invalidRes.body.fieldErrors).toHaveProperty('difficulty');
    });

    it('searches by name and description case-insensitively, filters by difficulty, and paginates properly', async () => {
      await adminAgent.post('/api/subjects').send({
        name: 'Java Programming',
        description: 'Learn OOP and concurrency',
        difficulty: 'Beginner',
      });
      await adminAgent.post('/api/subjects').send({
        name: 'C++ Systems',
        description: 'Memory safety and pointers',
        difficulty: 'Advanced',
      });
      await adminAgent.post('/api/subjects').send({
        name: 'JavaScript',
        description: 'Frontend DOM and async programming',
        difficulty: 'Beginner',
      });
      await adminAgent.post('/api/subjects').send({
        name: 'Distributed Systems',
        description: 'Consensus and replication',
        difficulty: 'Intermediate',
      });

      // Substring search across name (case-insensitive)
      const nameSearch = await request(app).get('/api/subjects?q=java');
      expect(nameSearch.status).toBe(200);
      expect(nameSearch.body.map((s) => s.name)).toEqual(['Java Programming', 'JavaScript']);

      // Search in description
      const descSearch = await request(app).get('/api/subjects?q=CONCURRENCY');
      expect(descSearch.status).toBe(200);
      expect(descSearch.body.map((s) => s.name)).toEqual(['Java Programming']);

      // Regex special character safety
      const regexSearch = await request(app).get('/api/subjects').query({ q: 'C++' });
      expect(regexSearch.status).toBe(200);
      expect(regexSearch.body.map((s) => s.name)).toEqual(['C++ Systems']);

      // Difficulty filtering
      const diffFilter = await request(app).get('/api/subjects?difficulty=Beginner');
      expect(diffFilter.status).toBe(200);
      expect(diffFilter.body).toHaveLength(2);

      // Combined search + difficulty + pagination
      const page1 = await request(app).get('/api/subjects?difficulty=Beginner&page=1&limit=1');
      expect(page1.status).toBe(200);
      expect(page1.headers['x-total-count']).toBe('2');
      expect(page1.body.items).toHaveLength(1);
      expect(page1.body.pagination).toEqual({
        page: 1,
        limit: 1,
        totalItems: 2,
        totalPages: 2,
        hasNextPage: true,
        hasPrevPage: false,
      });

      const page2 = await request(app).get('/api/subjects?difficulty=Beginner&page=2&limit=1');
      expect(page2.status).toBe(200);
      expect(page2.body.items).toHaveLength(1);
      expect(page2.body.items[0].id).not.toBe(page1.body.items[0].id);
      expect(page2.body.pagination).toEqual({
        page: 2,
        limit: 1,
        totalItems: 2,
        totalPages: 2,
        hasNextPage: false,
        hasPrevPage: true,
      });

      // Invalid pagination parameters
      expect((await request(app).get('/api/subjects?page=0&limit=5')).status).toBe(400);
      expect((await request(app).get('/api/subjects?page=1&limit=100')).status).toBe(400);
      expect((await request(app).get('/api/subjects?page=abc')).status).toBe(400);
      expect((await request(app).get('/api/subjects?difficulty=Invalid')).status).toBe(400);
    });
  });

  describe('Topic CRUD & Relationship Integrity', () => {
    it('creates, retrieves by subject in order, updates, and enforces Subject relationship rules', async () => {
      const subA = (await adminAgent.post('/api/subjects').send({ name: 'Subject A' })).body;
      const subB = (await adminAgent.post('/api/subjects').send({ name: 'Subject B' })).body;

      // Protected route: unauthenticated access denied
      expect((await request(app).get('/api/topics')).status).toBe(401);

      // Student cannot write topics
      expect(
        (await studentAgent.post('/api/topics').send({ subjectId: subA.id, name: 'Unauthorized' })).status
      ).toBe(403);

      // Invalid / nonexistent subjectId
      expect((await adminAgent.post('/api/topics').send({ subjectId: '123', name: 'Bad' })).status).toBe(400);
      expect(
        (await adminAgent.post('/api/topics').send({ subjectId: allocateTransitionalMongoId(), name: 'Missing' })).status
      ).toBe(404);

      const t2 = await adminAgent.post('/api/topics').send({
        subjectId: subA.id,
        name: 'Topic Two',
        order: 2,
        difficulty: 'Intermediate',
        estimatedMinutes: 30,
      });
      const t1 = await adminAgent.post('/api/topics').send({
        subjectId: subA.id,
        name: 'Topic One',
        order: 1,
        difficulty: 'Beginner',
        estimatedMinutes: 20,
      });
      await adminAgent.post('/api/topics').send({
        subjectId: subB.id,
        name: 'Topic One', // Allowed in different subject
        order: 1,
      });

      expect(t1.status).toBe(201);
      expect(t2.status).toBe(201);

      // Duplicate topic name in same subject rejected
      expect(
        (await adminAgent.post('/api/topics').send({ subjectId: subA.id, name: 'topic one' })).status
      ).toBe(409);

      // Enroll student in Subject A before accessing protected topics (Phase 3 enrollment gate)
      expect((await studentAgent.post('/api/enrollments').send({ subjectId: subA.id })).status).toBe(201);

      // Retrieve ordered topics for Subject A
      const listA = await studentAgent.get(`/api/topics?subjectId=${subA.id}`);
      expect(listA.status).toBe(200);
      expect(listA.body.map((t) => t.name)).toEqual(['Topic One', 'Topic Two']);

      // Retrieve by ID
      const single = await studentAgent.get(`/api/topics/${t1.body.id}`);
      expect(single.status).toBe(200);
      expect(single.body.subjectId).toBe(subA.id);

      // Reject updating topic with wrong subjectId
      const mismatchUpdate = await adminAgent.put(`/api/topics/${t1.body.id}`).send({
        subjectId: subB.id,
        name: 'Topic One Updated',
      });
      expect(mismatchUpdate.status).toBe(400);

      // Valid update
      const validUpdate = await adminAgent.put(`/api/topics/${t1.body.id}`).send({
        subjectId: subA.id,
        name: 'Topic One Updated',
        order: 1,
        estimatedMinutes: 25,
      });
      expect(validUpdate.status).toBe(200);
      expect(validUpdate.body.name).toBe('Topic One Updated');
    });
  });

  describe('Question CRUD & Role-Based Answer Projection Security', () => {
    it('returns correctAnswer and explanation to ADMIN, but strictly strips them from STUDENT HTTP responses', async () => {
      const subA = (await adminAgent.post('/api/subjects').send({ name: 'Java' })).body;
      const subB = (await adminAgent.post('/api/subjects').send({ name: 'Python' })).body;
      const topicA = (await adminAgent.post('/api/topics').send({ subjectId: subA.id, name: 'Basics' })).body;
      const topicB = (await adminAgent.post('/api/topics').send({ subjectId: subB.id, name: 'Syntax' })).body;

      // Mismatched subjectId & topicId rejected
      const mismatchRes = await adminAgent.post('/api/questions').send({
        subjectId: subA.id,
        topicId: topicB.id,
        question: 'Mismatch?',
        options: ['A', 'B', 'C', 'D'],
        correctAnswer: 0,
      });
      expect(mismatchRes.status).toBe(400);

      // Nonexistent topic rejected
      const missingTopicRes = await adminAgent.post('/api/questions').send({
        subjectId: subA.id,
        topicId: allocateTransitionalMongoId(),
        question: 'Missing topic?',
        options: ['A', 'B', 'C', 'D'],
        correctAnswer: 0,
      });
      expect(missingTopicRes.status).toBe(404);

      // Validation errors (3 options, correctAnswer=5)
      const invalidQ = await adminAgent.post('/api/questions').send({
        subjectId: subA.id,
        topicId: topicA.id,
        question: 'Invalid?',
        options: ['A', 'B', 'C'],
        correctAnswer: 5,
      });
      expect(invalidQ.status).toBe(400);
      expect(invalidQ.body.fieldErrors).toHaveProperty('options');
      expect(invalidQ.body.fieldErrors).toHaveProperty('correctAnswer');

      // Admin creates question
      const createQ = await adminAgent.post('/api/questions').send({
        subjectId: subA.id,
        topicId: topicA.id,
        question: 'Which keyword declares a class?',
        options: ['class', 'struct', 'def', 'fn'],
        correctAnswer: 0,
        explanation: 'SECRET_EXPLANATION_FOR_ADMIN_ONLY',
        difficulty: 'Easy',
      });
      expect(createQ.status).toBe(201);
      expect(createQ.body.correctAnswer).toBe(0);
      expect(createQ.body.explanation).toBe('SECRET_EXPLANATION_FOR_ADMIN_ONLY');

      const questionId = createQ.body.id;

      // Unauthenticated cannot read questions
      expect((await request(app).get('/api/questions')).status).toBe(401);

      // Student cannot create/update/delete questions
      expect(
        (await studentAgent.post('/api/questions').send({
          subjectId: subA.id,
          topicId: topicA.id,
          question: 'Hack?',
          options: ['1', '2', '3', '4'],
          correctAnswer: 1,
        })).status
      ).toBe(403);
      expect(
        (await studentAgent.put(`/api/questions/${questionId}`).send({
          subjectId: subA.id,
          topicId: topicA.id,
          question: 'Hack?',
          options: ['1', '2', '3', '4'],
          correctAnswer: 1,
        })).status
      ).toBe(403);
      expect((await studentAgent.delete(`/api/questions/${questionId}`)).status).toBe(403);

      // ADMIN serialized HTTP responses include correctAnswer and explanation
      const adminList = await adminAgent.get(`/api/questions?topicId=${topicA.id}`);
      expect(adminList.status).toBe(200);
      expect(adminList.body[0].correctAnswer).toBe(0);
      expect(adminList.body[0].explanation).toBe('SECRET_EXPLANATION_FOR_ADMIN_ONLY');

      const adminSingle = await adminAgent.get(`/api/questions/${questionId}`);
      expect(adminSingle.status).toBe(200);
      expect(adminSingle.body.correctAnswer).toBe(0);
      expect(adminSingle.body.explanation).toBe('SECRET_EXPLANATION_FOR_ADMIN_ONLY');

      // Enroll student in Java subject before reading protected questions (Phase 3 enrollment gate)
      expect((await studentAgent.post('/api/enrollments').send({ subjectId: subA.id })).status).toBe(201);

      // STUDENT serialized HTTP responses MUST NOT contain correctAnswer or explanation
      const studentList = await studentAgent.get(`/api/questions?topicId=${topicA.id}`);
      expect(studentList.status).toBe(200);
      expect(studentList.body).toHaveLength(1);
      expect(studentList.body[0]).toMatchObject({
        id: questionId,
        subjectId: subA.id,
        topicId: topicA.id,
        question: 'Which keyword declares a class?',
        options: ['class', 'struct', 'def', 'fn'],
        difficulty: 'Easy',
      });
      expect('correctAnswer' in studentList.body[0]).toBe(false);
      expect('explanation' in studentList.body[0]).toBe(false);
      expect(studentList.text).not.toContain('correctAnswer');
      expect(studentList.text).not.toContain('SECRET_EXPLANATION_FOR_ADMIN_ONLY');

      const studentSingle = await studentAgent.get(`/api/questions/${questionId}`);
      expect(studentSingle.status).toBe(200);
      expect('correctAnswer' in studentSingle.body).toBe(false);
      expect('explanation' in studentSingle.body).toBe(false);
      expect(studentSingle.text).not.toContain('correctAnswer');
      expect(studentSingle.text).not.toContain('SECRET_EXPLANATION_FOR_ADMIN_ONLY');

      // Admin update & delete
      const updated = await adminAgent.put(`/api/questions/${questionId}`).send({
        subjectId: subA.id,
        topicId: topicA.id,
        question: 'Updated question?',
        options: ['A', 'B', 'C', 'D'],
        correctAnswer: 2,
        explanation: 'Updated explanation',
        difficulty: 'Medium',
      });
      expect(updated.status).toBe(200);
      expect(updated.body.correctAnswer).toBe(2);

      const deleted = await adminAgent.delete(`/api/questions/${questionId}`);
      expect(deleted.status).toBe(204);
      expect((await adminAgent.get(`/api/questions/${questionId}`)).status).toBe(404);
    });
  });

  describe('Resource CRUD & Validation', () => {
    it('creates, retrieves, updates, deletes resources and validates topicId + URLs', async () => {
      const sub = (await adminAgent.post('/api/subjects').send({ name: 'Web' })).body;
      const topic = (await adminAgent.post('/api/topics').send({ subjectId: sub.id, name: 'HTML' })).body;

      // Unauthenticated blocked
      expect((await request(app).get('/api/resources')).status).toBe(401);

      // Student write blocked
      expect(
        (await studentAgent.post('/api/resources').send({
          topicId: topic.id,
          title: 'MDN',
          type: 'Documentation',
          url: 'https://developer.mozilla.org',
        })).status
      ).toBe(403);

      // Nonexistent topic
      expect(
        (await adminAgent.post('/api/resources').send({
          topicId: allocateTransitionalMongoId(),
          title: 'MDN',
          type: 'Documentation',
          url: 'https://developer.mozilla.org',
        })).status
      ).toBe(404);

      // Unsafe URL
      expect(
        (await adminAgent.post('/api/resources').send({
          topicId: topic.id,
          title: 'XSS',
          type: 'Article',
          url: 'javascript:alert(1)',
        })).status
      ).toBe(400);

      const created = await adminAgent.post('/api/resources').send({
        topicId: topic.id,
        title: 'MDN HTML Guide',
        description: 'Core HTML reference',
        type: 'Documentation',
        url: 'https://developer.mozilla.org/en-US/docs/Web/HTML',
        estimatedMinutes: 20,
      });
      expect(created.status).toBe(201);

      // Duplicate title in same topic
      expect(
        (await adminAgent.post('/api/resources').send({
          topicId: topic.id,
          title: 'mdn html guide',
          url: 'https://example.com',
        })).status
      ).toBe(409);

      // Enroll student in Web subject before reading protected resources (Phase 3 enrollment gate)
      expect((await studentAgent.post('/api/enrollments').send({ subjectId: sub.id })).status).toBe(201);

      const listRes = await studentAgent.get(`/api/resources?topicId=${topic.id}`);
      expect(listRes.status).toBe(200);
      expect(listRes.body).toHaveLength(1);

      const getRes = await studentAgent.get(`/api/resources/${created.body.id}`);
      expect(getRes.status).toBe(200);

      const updateRes = await adminAgent.put(`/api/resources/${created.body.id}`).send({
        topicId: topic.id,
        title: 'MDN HTML Updated',
        type: 'Article',
        url: 'https://developer.mozilla.org',
        estimatedMinutes: 15,
      });
      expect(updateRes.status).toBe(200);
      expect(updateRes.body.title).toBe('MDN HTML Updated');

      expect((await adminAgent.delete(`/api/resources/${created.body.id}`)).status).toBe(204);
      expect((await adminAgent.get(`/api/resources/${created.body.id}`)).status).toBe(404);
    });
  });

  describe('Curriculum Seeder', () => {
    it('seeds starter curriculum idempotently only when enabled', async () => {
      const skipped = await seedCurriculum({ enabled: false });
      expect(skipped).toEqual({ skipped: true, createdSubjects: [] });
      expect(await subjectRepository.countAll()).toBe(0);

      const seeded = await seedCurriculum({ enabled: true });
      expect(seeded.skipped).toBe(false);
      expect(seeded.createdSubjects).toEqual(['Java Programming', 'JavaScript']);
      expect(await subjectRepository.countAll()).toBe(2);
      expect(await topicRepository.countAll()).toBe(9);

      // Re-running does not duplicate or overwrite
      const secondRun = await seedCurriculum({ enabled: true });
      expect(secondRun.createdSubjects).toEqual([]);
      expect(await subjectRepository.countAll()).toBe(2);
    });
  });
});
