import { assertTestDatabaseName, buildTestPostgresPoolConfig, getPgPool } from '../../src/config/postgres.js';
import { ENROLLMENT_STATUSES } from '../../src/modules/enrollments/enrollment.constants.js';
import { toEnrollmentBaseResponse } from '../../src/modules/enrollments/enrollment.mapper.js';
import { enrollmentRepository } from '../../src/modules/enrollments/enrollment.repository.js';
import { identityRepository } from '../../src/modules/identity/identity.repository.js';
import { serializeQuestionForRole } from '../../src/modules/questions/question.mapper.js';
import { questionRepository } from '../../src/modules/questions/question.repository.js';
import { ROLES } from '../../src/modules/identity/identity.constants.js';
import { toResourceResponse } from '../../src/modules/resources/resource.mapper.js';
import { resourceRepository } from '../../src/modules/resources/resource.repository.js';
import { toSubjectResponse } from '../../src/modules/subjects/subject.mapper.js';
import { subjectRepository } from '../../src/modules/subjects/subject.repository.js';
import { toTopicResponse } from '../../src/modules/topics/topic.mapper.js';
import { topicRepository } from '../../src/modules/topics/topic.repository.js';
import { allocateTransitionalMongoId } from '../../src/utils/pgRepositoryUtils.js';
import { ensurePgIdentityTestSchema } from './pgIdentityTestHelper.js';

export async function ensurePgCurriculumTestSchema() {
  await ensurePgIdentityTestSchema();
}

export async function clearPgCurriculumAndEnrollments() {
  await ensurePgCurriculumTestSchema();
  const testConfig = buildTestPostgresPoolConfig();
  assertTestDatabaseName(testConfig.database);
  const pool = getPgPool();
  await pool.query(
    'TRUNCATE TABLE quiz_attempt_question_results, quiz_attempt_topic_scores, quiz_attempts, lesson_resource_completions, lesson_progress, enrollments, resources, questions, topic_prerequisites, topics, subjects RESTART IDENTITY CASCADE',
  );
}

export async function createPgSubject({
  name,
  description = '',
  image = null,
  difficulty = null,
  legacyMongoId,
}) {
  await ensurePgCurriculumTestSchema();
  const created = await subjectRepository.createSubject({
    name,
    description,
    image,
    difficulty,
    legacyMongoId: legacyMongoId ?? allocateTransitionalMongoId(),
  });
  return {
    ...toSubjectResponse(created),
    pgId: created.id,
  };
}

export async function createPgTopic({
  subjectId,
  name,
  description = '',
  order = 1,
  difficulty = null,
  estimatedMinutes = null,
  prerequisites = null,
  legacyMongoId,
}) {
  await ensurePgCurriculumTestSchema();
  const subject = await subjectRepository.findByLegacyMongoId(String(subjectId));
  if (!subject) {
    throw new Error(`Parent subject ${subjectId} not found in test PG DB`);
  }
  const created = await topicRepository.createTopic({
    subjectId: subject.id,
    name,
    description,
    order,
    difficulty,
    estimatedMinutes,
    prerequisites,
    legacyMongoId: legacyMongoId ?? allocateTransitionalMongoId(),
  });
  return {
    ...toTopicResponse(created),
    pgId: created.id,
  };
}

export async function createPgQuestion({
  subjectId,
  topicId,
  question,
  options,
  correctAnswer,
  explanation = '',
  difficulty = null,
  legacyMongoId,
}) {
  await ensurePgCurriculumTestSchema();
  const [subject, topic] = await Promise.all([
    subjectRepository.findByLegacyMongoId(String(subjectId)),
    topicRepository.findByLegacyMongoId(String(topicId)),
  ]);
  if (!subject || !topic) {
    throw new Error(`Parent subject/topic (${subjectId}, ${topicId}) not found in test PG DB`);
  }
  const created = await questionRepository.createQuestion({
    subjectId: subject.id,
    topicId: topic.id,
    question,
    options,
    correctAnswer,
    explanation,
    difficulty,
    legacyMongoId: legacyMongoId ?? allocateTransitionalMongoId(),
  });
  return {
    ...serializeQuestionForRole(created, ROLES.ADMIN),
    pgId: created.id,
  };
}

export async function createPgResource({
  topicId,
  title,
  description = '',
  type = null,
  url,
  estimatedMinutes = null,
  legacyMongoId,
}) {
  await ensurePgCurriculumTestSchema();
  const topic = await topicRepository.findByLegacyMongoId(String(topicId));
  if (!topic) {
    throw new Error(`Parent topic ${topicId} not found in test PG DB`);
  }
  const created = await resourceRepository.createResource({
    topicId: topic.id,
    title,
    description,
    type,
    url,
    estimatedMinutes,
    legacyMongoId: legacyMongoId ?? allocateTransitionalMongoId(),
  });
  return {
    ...toResourceResponse(created),
    pgId: created.id,
  };
}

export async function createPgEnrollment({
  studentId,
  subjectId,
  status = ENROLLMENT_STATUSES.ENROLLED,
  legacyMongoId,
}) {
  await ensurePgCurriculumTestSchema();
  const [student, subject] = await Promise.all([
    identityRepository.findByLegacyMongoId(String(studentId)),
    subjectRepository.findByLegacyMongoId(String(subjectId)),
  ]);
  if (!student || !subject) {
    throw new Error(`Student/subject (${studentId}, ${subjectId}) not found in test PG DB`);
  }
  const created = await enrollmentRepository.createEnrollment({
    studentId: student.id,
    subjectId: subject.id,
    status,
    legacyMongoId: legacyMongoId ?? allocateTransitionalMongoId(),
  });
  return {
    ...toEnrollmentBaseResponse(created),
    pgId: created.id,
  };
}
