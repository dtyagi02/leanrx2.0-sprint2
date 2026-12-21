import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { closePgPool, getPgPool } from '../src/config/postgres.js';
import { ENROLLMENT_STATUSES } from '../src/modules/enrollments/enrollment.constants.js';
import { enrollmentRepository } from '../src/modules/enrollments/enrollment.repository.js';
import { progressRepository } from '../src/modules/progress/progress.repository.js';
import { completeResource, completeTopic } from '../src/modules/progress/progress.service.js';
import { questionRepository } from '../src/modules/questions/question.repository.js';
import { QUIZ_TYPES } from '../src/modules/quizzes/quizAttempt.constants.js';
import { quizAttemptRepository } from '../src/modules/quizzes/quizAttempt.repository.js';
import { submitQuizAttempt } from '../src/modules/quizzes/quizAttempt.service.js';
import { resourceRepository } from '../src/modules/resources/resource.repository.js';
import { deleteSubjectCascade } from '../src/modules/subjects/subject.service.js';
import { deleteTopicCascade } from '../src/modules/topics/topic.service.js';
import { allocateTransitionalMongoId } from '../src/utils/pgRepositoryUtils.js';
import { withPgTransaction } from '../src/utils/postgresTransaction.js';
import { isValidUuid } from '../src/utils/uuid.js';
import {
  clearPgCurriculumAndEnrollments,
  createPgEnrollment,
  createPgQuestion,
  createPgResource,
  createPgSubject,
  createPgTopic,
  ensurePgCurriculumTestSchema,
} from './helpers/pgCurriculumTestHelper.js';
import { clearPgUsers, createPgUser } from './helpers/pgIdentityTestHelper.js';

describe('Phase 4: Progress & QuizAttempt Repositories, Constraints, Immutability & Concurrency', () => {
  beforeAll(async () => {
    await ensurePgCurriculumTestSchema();
  });

  beforeEach(async () => {
    await clearPgCurriculumAndEnrollments();
    await clearPgUsers();
  });

  afterAll(async () => {
    await closePgPool();
  });

  it('enforces composite FK integrity for lesson_progress and same-topic resource completions', async () => {
    const student = await createPgUser({ username: 'repo_fk_student', role: 'STUDENT' });
    const otherStudent = await createPgUser({ username: 'repo_fk_other', role: 'STUDENT' });
    const subA = await createPgSubject({ name: 'Subject A' });
    const subB = await createPgSubject({ name: 'Subject B' });
    const tA = await createPgTopic({ subjectId: subA.id, name: 'Topic A', order: 1 });
    const tA2 = await createPgTopic({ subjectId: subA.id, name: 'Topic A2', order: 2 });
    const tB = await createPgTopic({ subjectId: subB.id, name: 'Topic B', order: 1 });
    const rA = await createPgResource({ topicId: tA.id, title: 'Res A', url: 'https://example.com/ra' });
    const rA2 = await createPgResource({ topicId: tA2.id, title: 'Res A2', url: 'https://example.com/ra2' });
    const enrA = await createPgEnrollment({ studentId: student.id, subjectId: subA.id });
    await createPgEnrollment({ studentId: otherStudent.id, subjectId: subA.id });

    // 1. Mismatched (enrollment_id, student_id, subject_id) must fail composite FK
    await expect(
      progressRepository.insertBackfilled({
        legacyMongoId: allocateTransitionalMongoId(),
        studentId: otherStudent.pgId,
        enrollmentId: enrA.pgId,
        subjectId: subA.pgId,
        topicId: tA.pgId,
      })
    ).rejects.toThrow(/Referenced parent record was not found|foreign key/i);

    // 2. Topic from Subject B inside Subject A progress must fail (topic_id, subject_id) FK
    await expect(
      progressRepository.insertBackfilled({
        legacyMongoId: allocateTransitionalMongoId(),
        studentId: student.pgId,
        enrollmentId: enrA.pgId,
        subjectId: subA.pgId,
        topicId: tB.pgId,
      })
    ).rejects.toThrow();

    // 3. Valid lesson_progress + cross-topic resource completion must fail fk_lrc_resource_topic
    const { record: validProgress } = await progressRepository.insertBackfilled({
      legacyMongoId: allocateTransitionalMongoId(),
      studentId: student.pgId,
      enrollmentId: enrA.pgId,
      subjectId: subA.pgId,
      topicId: tA.pgId,
    });
    expect(isValidUuid(validProgress.id)).toBe(true);

    const pool = getPgPool();
    await expect(
      pool.query(
        `INSERT INTO lesson_resource_completions (lesson_progress_id, topic_id, resource_id) VALUES ($1, $2, $3)`,
        [validProgress.id, tA.pgId, rA2.pgId]
      )
    ).rejects.toThrow();

    // 4. Valid same-topic resource completion succeeds, and resource deletion cascades completion only
    await withPgTransaction(async (client) => {
      await progressRepository.addResourceCompletion(
        { progressId: validProgress.id, topicId: tA.pgId, resourceId: rA.pgId },
        { executor: client }
      );
    });
    let loaded = await progressRepository.findById(validProgress.id);
    expect(loaded.completedResourcePgIds).toEqual([rA.pgId]);

    await resourceRepository.deleteById(rA.pgId);
    loaded = await progressRepository.findById(validProgress.id);
    expect(loaded).not.toBeNull();
    expect(loaded.completedResourcePgIds).toEqual([]);
  });

  it('enforces DB-level quiz attempt immutability, preserves snapshots on topic/question delete, and cascades on subject delete', async () => {
    const student = await createPgUser({ username: 'repo_immut_stud', role: 'STUDENT' });
    const sub = await createPgSubject({ name: 'Algorithms' });
    const topic = await createPgTopic({ subjectId: sub.id, name: 'Graphs', order: 1 });
    const question = await createPgQuestion({
      subjectId: sub.id,
      topicId: topic.id,
      question: 'Original Graph Question?',
      options: ['BFS', 'DFS', 'Dijkstra', 'Prim'],
      correctAnswer: 2,
      explanation: 'Dijkstra finds shortest paths with non-negative weights.',
    });
    await createPgEnrollment({ studentId: student.id, subjectId: sub.id });

    const created = await quizAttemptRepository.createAttempt({
      legacyMongoId: allocateTransitionalMongoId(),
      studentId: student.pgId,
      subjectId: sub.pgId,
      topicId: topic.pgId,
      originalTopicId: topic.id,
      quizType: QUIZ_TYPES.TOPIC,
      score: 100,
      total: 1,
      correctCount: 1,
      incorrectCount: 0,
      topicScores: [{ topicId: topic.pgId, originalTopicId: topic.id, correct: 1, total: 1, score: 100 }],
      questionResults: [
        {
          questionId: question.pgId,
          originalQuestionId: question.id,
          subjectId: sub.pgId,
          topicId: topic.pgId,
          originalTopicId: topic.id,
          questionText: question.question,
          options: question.options,
          selectedAnswer: 2,
          correctAnswer: 2,
          correct: true,
          explanation: 'Dijkstra finds shortest paths with non-negative weights.',
        },
      ],
    });

    const pool = getPgPool();

    // Direct UPDATE on quiz_attempts, topic_scores, or question_results (including arbitrary manual pointer nullification while parents exist) must be blocked by triggers
    await expect(
      pool.query('UPDATE quiz_attempts SET score = 0 WHERE id = $1', [created.id])
    ).rejects.toThrow(/immutable/i);
    await expect(
      pool.query('UPDATE quiz_attempts SET topic_id = NULL WHERE id = $1', [created.id])
    ).rejects.toThrow(/immutable/i);
    await expect(
      pool.query('UPDATE quiz_attempts SET topic_id = NULL, score = 0 WHERE id = $1', [created.id])
    ).rejects.toThrow(/immutable/i);
    await expect(
      pool.query('UPDATE quiz_attempt_topic_scores SET score = 0 WHERE attempt_id = $1', [created.id])
    ).rejects.toThrow(/immutable/i);
    await expect(
      pool.query('UPDATE quiz_attempt_topic_scores SET topic_id = NULL WHERE attempt_id = $1', [
        created.id,
      ])
    ).rejects.toThrow(/immutable/i);
    await expect(
      pool.query('UPDATE quiz_attempt_question_results SET question_text = $1 WHERE attempt_id = $2', [
        'Tampered',
        created.id,
      ])
    ).rejects.toThrow(/immutable/i);
    await expect(
      pool.query('UPDATE quiz_attempt_question_results SET question_id = NULL WHERE attempt_id = $1', [
        created.id,
      ])
    ).rejects.toThrow(/immutable/i);
    await expect(
      pool.query('UPDATE quiz_attempt_question_results SET topic_id = NULL WHERE attempt_id = $1', [
        created.id,
      ])
    ).rejects.toThrow(/immutable/i);
    await expect(
      pool.query(
        'UPDATE quiz_attempt_question_results SET question_id = NULL, explanation = $1 WHERE attempt_id = $2',
        ['Tampered', created.id]
      )
    ).rejects.toThrow(/immutable/i);

    // Direct DELETE on quiz_attempts or child snapshot tables while parents exist must be blocked by triggers
    await expect(
      pool.query('DELETE FROM quiz_attempts WHERE id = $1', [created.id])
    ).rejects.toThrow(/cannot be deleted directly/i);
    await expect(
      pool.query('DELETE FROM quiz_attempt_topic_scores WHERE attempt_id = $1', [created.id])
    ).rejects.toThrow(/cannot be deleted directly/i);
    await expect(
      pool.query('DELETE FROM quiz_attempt_question_results WHERE attempt_id = $1', [created.id])
    ).rejects.toThrow(/cannot be deleted directly/i);
    expect(await quizAttemptRepository.findById(created.id)).not.toBeNull();
    expect(
      (await pool.query('SELECT COUNT(*)::int AS c FROM quiz_attempt_topic_scores WHERE attempt_id = $1', [created.id])).rows[0].c
    ).toBe(1);
    expect(
      (await pool.query('SELECT COUNT(*)::int AS c FROM quiz_attempt_question_results WHERE attempt_id = $1', [created.id])).rows[0].c
    ).toBe(1);

    // Deleting individual Question -> ON DELETE SET NULL preserves question_text, options, and originalQuestionId
    await questionRepository.deleteById(question.pgId);
    let afterQDelete = await quizAttemptRepository.findById(created.id);
    expect(afterQDelete).not.toBeNull();
    expect(afterQDelete.questionResults[0]).toMatchObject({
      questionId: null,
      questionLegacyMongoId: null,
      originalQuestionId: question.id,
      questionText: 'Original Graph Question?',
      options: ['BFS', 'DFS', 'Dijkstra', 'Prim'],
      selectedAnswer: 2,
      correctAnswer: 2,
      correct: true,
    });

    // Deleting Topic -> ON DELETE SET NULL preserves attempt and topic/question snapshots
    await deleteTopicCascade(topic.id);
    const afterTopicDelete = await quizAttemptRepository.findById(created.id);
    expect(afterTopicDelete).not.toBeNull();
    expect(afterTopicDelete.topicId).toBeNull();
    expect(afterTopicDelete.originalTopicId).toBe(topic.id);
    expect(afterTopicDelete.topicScores[0]).toMatchObject({
      topicId: null,
      originalTopicId: topic.id,
      score: 100,
    });
    expect(afterTopicDelete.questionResults[0].questionText).toBe('Original Graph Question?');

    // Deleting entire Subject -> intentional ON DELETE CASCADE removes historical attempts and child snapshots
    await deleteSubjectCascade(sub.id);
    expect(await quizAttemptRepository.findById(created.id)).toBeNull();
    expect(await quizAttemptRepository.countAll()).toBe(0);
    expect(
      (await pool.query('SELECT COUNT(*)::int AS c FROM quiz_attempt_topic_scores')).rows[0].c
    ).toBe(0);
    expect(
      (await pool.query('SELECT COUNT(*)::int AS c FROM quiz_attempt_question_results')).rows[0].c
    ).toBe(0);
  });

  it('maintains exact consistency under concurrent resource completions and quiz submissions without deadlocks', async () => {
    const student = await createPgUser({ username: 'repo_conc_stud', role: 'STUDENT' });
    const sub = await createPgSubject({ name: 'Concurrency' });
    const topic = await createPgTopic({ subjectId: sub.id, name: 'Locks', order: 1 });
    const r1 = await createPgResource({ topicId: topic.id, title: 'R1', url: 'https://example.com/1' });
    const r2 = await createPgResource({ topicId: topic.id, title: 'R2', url: 'https://example.com/2' });
    const r3 = await createPgResource({ topicId: topic.id, title: 'R3', url: 'https://example.com/3' });
    const q1 = await createPgQuestion({
      subjectId: sub.id,
      topicId: topic.id,
      question: 'Lock order?',
      options: ['Parent to Child', 'Random', 'None', 'Client'],
      correctAnswer: 0,
    });
    const enrollment = await createPgEnrollment({ studentId: student.id, subjectId: sub.id });

    // Phase A: Concurrent resource completions preserve all 3 completedResourcePgIds without lost updates
    await Promise.all([
      completeResource(student.id, r1.id),
      completeResource(student.id, r2.id),
      completeResource(student.id, r3.id),
    ]);

    const midProgress = await progressRepository.findByStudentAndTopic(student.pgId, topic.pgId);
    expect(new Set(midProgress.completedResourcePgIds)).toEqual(new Set([r1.pgId, r2.pgId, r3.pgId]));
    expect(midProgress.completed).toBe(false);

    // Phase B: Concurrent passing & failing quiz submissions preserve monotonic best score, completion, and enrollment COMPLETED
    await Promise.all([
      submitQuizAttempt(student.id, {
        subjectId: sub.id,
        topicId: topic.id,
        quizType: QUIZ_TYPES.TOPIC,
        questionResults: [{ questionId: q1.id, selectedAnswer: 0 }],
      }),
      submitQuizAttempt(student.id, {
        subjectId: sub.id,
        topicId: topic.id,
        quizType: QUIZ_TYPES.TOPIC,
        questionResults: [{ questionId: q1.id, selectedAnswer: 1 }],
      }),
    ]);

    const finalProgress = await progressRepository.findByStudentAndTopic(student.pgId, topic.pgId);
    expect(new Set(finalProgress.completedResourcePgIds)).toEqual(new Set([r1.pgId, r2.pgId, r3.pgId]));
    expect(finalProgress.completed).toBe(true);
    expect(finalProgress.quizPassed).toBe(true);
    expect(finalProgress.bestQuizScore).toBe(100);
    expect(await quizAttemptRepository.countAll({ studentId: student.pgId })).toBe(2);

    const updatedEnrollment = await enrollmentRepository.findById(enrollment.pgId);
    expect(updatedEnrollment.status).toBe(ENROLLMENT_STATUSES.COMPLETED);
    expect(updatedEnrollment.completedAt).toBeTruthy();
  });

  it('preserves enrollment completedAt across repeated/concurrent completions and clears on reopen', async () => {
    const student = await createPgUser({ username: 'repo_comp_ts', role: 'STUDENT' });
    const sub = await createPgSubject({ name: 'Timestamp Consistency' });
    const t1 = await createPgTopic({ subjectId: sub.id, name: 'Topic 1', order: 1 });
    const t2 = await createPgTopic({ subjectId: sub.id, name: 'Topic 2', order: 2 });
    const q1 = await createPgQuestion({
      subjectId: sub.id,
      topicId: t1.id,
      question: 'Q1?',
      options: ['A', 'B', 'C', 'D'],
      correctAnswer: 0,
    });
    const r2 = await createPgResource({ topicId: t2.id, title: 'R2', url: 'https://example.com/r2' });
    const enrollment = await createPgEnrollment({ studentId: student.id, subjectId: sub.id });

    // Complete topic 1 first -> enrollment IN_PROGRESS, completedAt still null
    await submitQuizAttempt(student.id, {
      subjectId: sub.id,
      topicId: t1.id,
      quizType: QUIZ_TYPES.TOPIC,
      questionResults: [{ questionId: q1.id, selectedAnswer: 0 }],
    });
    let current = await enrollmentRepository.findById(enrollment.pgId);
    expect(current.status).toBe(ENROLLMENT_STATUSES.IN_PROGRESS);
    expect(current.completedAt).toBeNull();

    // Complete topic 2 -> first transition to COMPLETED sets completedAt
    await completeResource(student.id, r2.id);
    await completeTopic(student.id, t2.id);
    current = await enrollmentRepository.findById(enrollment.pgId);
    expect(current.status).toBe(ENROLLMENT_STATUSES.COMPLETED);
    expect(current.completedAt).toBeTruthy();
    const originalCompletedAtMs = new Date(current.completedAt).getTime();

    // Small pause ensures any erroneous re-stamping produces a distinct timestamp
    await new Promise((resolve) => setTimeout(resolve, 25));

    // Concurrent repeated completion operations must preserve exact original completedAt
    await Promise.all([
      submitQuizAttempt(student.id, {
        subjectId: sub.id,
        topicId: t1.id,
        quizType: QUIZ_TYPES.TOPIC,
        questionResults: [{ questionId: q1.id, selectedAnswer: 0 }],
      }),
      completeResource(student.id, r2.id),
      completeTopic(student.id, t2.id),
    ]);

    current = await enrollmentRepository.findById(enrollment.pgId);
    expect(current.status).toBe(ENROLLMENT_STATUSES.COMPLETED);
    expect(new Date(current.completedAt).getTime()).toBe(originalCompletedAtMs);

    // Adding a new topic and accessing it reopens enrollment -> IN_PROGRESS with completedAt = null
    const t3 = await createPgTopic({ subjectId: sub.id, name: 'Topic 3', order: 3 });
    const r3 = await createPgResource({ topicId: t3.id, title: 'R3', url: 'https://example.com/r3' });
    await completeResource(student.id, r3.id);
    current = await enrollmentRepository.findById(enrollment.pgId);
    expect(current.status).toBe(ENROLLMENT_STATUSES.IN_PROGRESS);
    expect(current.completedAt).toBeNull();

    // Concurrent completion of final topic 3 transitions cleanly back to COMPLETED with a new completedAt
    await new Promise((resolve) => setTimeout(resolve, 25));
    await Promise.all([
      completeTopic(student.id, t3.id),
      completeTopic(student.id, t3.id),
    ]);
    current = await enrollmentRepository.findById(enrollment.pgId);
    expect(current.status).toBe(ENROLLMENT_STATUSES.COMPLETED);
    expect(current.completedAt).toBeTruthy();
    expect(new Date(current.completedAt).getTime()).toBeGreaterThan(originalCompletedAtMs);
  });
});
