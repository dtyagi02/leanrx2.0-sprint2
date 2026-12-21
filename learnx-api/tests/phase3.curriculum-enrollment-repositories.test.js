import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { closePgPool, getPgPool } from '../src/config/postgres.js';
import { ENROLLMENT_STATUSES } from '../src/modules/enrollments/enrollment.constants.js';
import { enrollmentRepository } from '../src/modules/enrollments/enrollment.repository.js';
import { ROLES } from '../src/modules/identity/identity.constants.js';
import { questionRepository } from '../src/modules/questions/question.repository.js';
import { resourceRepository } from '../src/modules/resources/resource.repository.js';
import { subjectRepository } from '../src/modules/subjects/subject.repository.js';
import { topicRepository } from '../src/modules/topics/topic.repository.js';
import { withPgTransaction } from '../src/utils/postgresTransaction.js';
import { isValidUuid } from '../src/utils/uuid.js';
import { clearPgUsers, createPgUser, ensurePgIdentityTestSchema } from './helpers/pgIdentityTestHelper.js';

describe('Phase 3: Curriculum & Enrollment PostgreSQL Repositories (learnx_test)', () => {
  beforeAll(async () => {
    await ensurePgIdentityTestSchema();
  });

  beforeEach(async () => {
    await clearPgUsers();
  });

  afterAll(async () => {
    await closePgPool();
  });

  it('performs full CRUD across subjects, topics (with topic_prerequisites), questions, resources, and enrollments', async () => {
    const student = await createPgUser({ username: 'repo_stud', name: 'Repo Student', role: ROLES.STUDENT });

    const subject = await subjectRepository.createSubject({
      name: 'Algorithms & Data Structures',
      description: 'Core CS foundation',
      difficulty: 'Intermediate',
      legacyMongoId: '6b200132651fc2b2aef24401',
    });
    expect(isValidUuid(subject.id)).toBe(true);

    const topic1 = await topicRepository.createTopic({
      subjectId: subject.id,
      name: 'Arrays',
      order: 1,
      prerequisites: 'None',
      legacyMongoId: '6b200132651fc2b2aef24402',
    });
    const topic2 = await topicRepository.createTopic({
      subjectId: subject.id,
      name: 'Linked Lists',
      order: 2,
      prerequisites: 'Arrays',
      legacyMongoId: '6b200132651fc2b2aef24403',
    });

    const prereqIds = await topicRepository.getPrerequisiteTopicIds(topic2.id);
    expect(prereqIds).toEqual([topic1.id]);

    const question = await questionRepository.createQuestion({
      subjectId: subject.id,
      topicId: topic2.id,
      question: 'Time complexity of head insertion?',
      options: ['O(1)', 'O(log n)', 'O(n)', 'O(n^2)'],
      correctAnswer: 0,
      explanation: 'Prepending updates head reference directly.',
      difficulty: 'Easy',
      legacyMongoId: '6b200132651fc2b2aef24404',
    });
    expect(question.correctAnswer).toBe(0);

    // Student projection omits answer key and explanation at SQL SELECT level
    const hiddenQuestion = await questionRepository.findById(question.id, { includeAnswerFields: false });
    expect(hiddenQuestion.correctAnswer).toBeUndefined();
    expect(hiddenQuestion.explanation).toBeUndefined();

    const resource = await resourceRepository.createResource({
      topicId: topic2.id,
      title: 'Linked List Visualization',
      type: 'Article',
      url: 'https://learnx.test/ll',
      estimatedMinutes: 15,
      legacyMongoId: '6b200132651fc2b2aef24405',
    });
    expect(resource.topicId).toBe(topic2.id);

    const enrollment = await enrollmentRepository.createEnrollment({
      studentId: student.pgId,
      subjectId: subject.id,
      legacyMongoId: '6b200132651fc2b2aef24406',
    });
    expect(enrollment.status).toBe(ENROLLMENT_STATUSES.ENROLLED);

    const updatedSubject = await subjectRepository.updateById(subject.id, {
      name: 'Algorithms & DS v2',
      description: 'Updated description',
      image: null,
      difficulty: 'Advanced',
    });
    expect(updatedSubject.name).toBe('Algorithms & DS v2');

    const updatedTopic = await topicRepository.updateById(topic2.id, {
      name: 'Doubly Linked Lists',
      order: 2,
      prerequisites: 'None',
    });
    expect(updatedTopic.name).toBe('Doubly Linked Lists');
    expect(await topicRepository.getPrerequisiteTopicIds(topic2.id)).toEqual([]);

    expect(await resourceRepository.deleteById(resource.id)).not.toBeNull();
    expect(await questionRepository.deleteById(question.id)).not.toBeNull();
    expect(await topicRepository.deleteById(topic2.id)).not.toBeNull();
    expect(await subjectRepository.deleteById(subject.id)).not.toBeNull();
    expect(await enrollmentRepository.findById(enrollment.id)).toBeNull();
  });

  it('enforces strict separate UUID vs ObjectId validators, FK constraints, unique constraints, and withPgTransaction rollback', async () => {
    const student = await createPgUser({ username: 'fk_stud', name: 'FK Stud', role: ROLES.STUDENT });
    const sub1 = await subjectRepository.createSubject({ name: 'Sub 1', legacyMongoId: '6b200132651fc2b2aef24501' });
    const sub2 = await subjectRepository.createSubject({ name: 'Sub 2', legacyMongoId: '6b200132651fc2b2aef24502' });
    const t2 = await topicRepository.createTopic({ subjectId: sub2.id, name: 'T2', legacyMongoId: '6b200132651fc2b2aef24503' });

    // Separate validators
    await expect(subjectRepository.findById(sub1.legacyMongoId)).rejects.toThrow(/valid UUID/);
    await expect(subjectRepository.findByLegacyMongoId(sub1.id)).rejects.toThrow(/valid ObjectId/);
    await expect(topicRepository.findById(t2.legacyMongoId)).rejects.toThrow(/valid UUID/);
    await expect(enrollmentRepository.findByLegacyMongoId(sub1.id)).rejects.toThrow(/valid ObjectId/);

    // Duplicate case-insensitive Subject name & unique enrollment constraints
    await expect(subjectRepository.createSubject({ name: 'SUB 1' })).rejects.toMatchObject({ status: 409 });

    await enrollmentRepository.createEnrollment({
      studentId: student.pgId,
      subjectId: sub1.id,
      legacyMongoId: '6b200132651fc2b2aef24504',
    });
    await expect(
      enrollmentRepository.createEnrollment({
        studentId: student.pgId,
        subjectId: sub1.id,
        legacyMongoId: '6b200132651fc2b2aef24505',
      })
    ).rejects.toMatchObject({ status: 409 });

    // Composite FK rejects Question linking sub1 with t2 (which belongs to sub2)
    await expect(
      questionRepository.createQuestion({
        subjectId: sub1.id,
        topicId: t2.id,
        question: 'Cross subject?',
        options: ['a', 'b', 'c', 'd'],
        correctAnswer: 0,
      })
    ).rejects.toMatchObject({ status: 400 });

    // Transaction rollback leaves zero partial rows
    await expect(
      withPgTransaction(
        async (client) => {
          await subjectRepository.createSubject(
            { name: 'Rolled Back Subject', legacyMongoId: '6b200132651fc2b2aef24506' },
            { executor: client }
          );
          throw new Error('Abort TX');
        },
        { pool: getPgPool() }
      )
    ).rejects.toThrow('Abort TX');

    expect(await subjectRepository.findByNameCaseInsensitive('Rolled Back Subject')).toBeNull();
  });
});
