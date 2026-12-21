import { badRequest, notFound } from '../../utils/ApiError.js';
import { allocateTransitionalMongoId } from '../../utils/pgRepositoryUtils.js';
import { ROLES } from '../identity/identity.constants.js';
import { subjectRepository } from '../subjects/subject.repository.js';
import { topicRepository } from '../topics/topic.repository.js';
import { serializeQuestionForRole } from './question.mapper.js';
import { questionRepository } from './question.repository.js';

export { serializeQuestionForRole };

async function validateQuestionParentRefs({ subjectId, topicId }) {
  const [subject, topic] = await Promise.all([
    subjectRepository.findByLegacyMongoId(subjectId),
    topicRepository.findByLegacyMongoId(topicId),
  ]);

  if (!subject) {
    throw notFound(`Subject ${subjectId} not found`);
  }
  if (!topic) {
    throw notFound(`Topic ${topicId} not found`);
  }
  if (topic.subjectId !== subject.id) {
    throw badRequest('Topic does not belong to the specified subject');
  }

  return { pgSubjectId: subject.id, pgTopicId: topic.id };
}

export async function listQuestions({ topicId, enrolledSubjectIds } = {}, role = ROLES.STUDENT) {
  const includeAnswerFields = role === ROLES.ADMIN;

  if (topicId) {
    const topic = await topicRepository.findByLegacyMongoId(topicId);
    if (!topic) return [];
    const questions = await questionRepository.list(
      { topicId: topic.id },
      { includeAnswerFields }
    );
    return questions.map((question) => serializeQuestionForRole(question, role));
  }

  if (Array.isArray(enrolledSubjectIds)) {
    if (enrolledSubjectIds.length === 0) return [];
    const subjects = await subjectRepository.findManyByLegacyMongoIds(enrolledSubjectIds);
    const questions = await questionRepository.list(
      { enrolledSubjectIds: subjects.map((s) => s.id) },
      { includeAnswerFields }
    );
    return questions.map((question) => serializeQuestionForRole(question, role));
  }

  const questions = await questionRepository.list({}, { includeAnswerFields });
  return questions.map((question) => serializeQuestionForRole(question, role));
}

export async function getQuestionById(id, role = ROLES.STUDENT) {
  const includeAnswerFields = role === ROLES.ADMIN;
  const question = await questionRepository.findByLegacyMongoId(id, { includeAnswerFields });
  if (!question) {
    throw notFound(`Question ${id} not found`);
  }
  return serializeQuestionForRole(question, role);
}

export async function createQuestion(payload) {
  const { pgSubjectId, pgTopicId } = await validateQuestionParentRefs(payload);
  const created = await questionRepository.createQuestion({
    ...payload,
    subjectId: pgSubjectId,
    topicId: pgTopicId,
    legacyMongoId: allocateTransitionalMongoId(),
  });
  return serializeQuestionForRole(created, ROLES.ADMIN);
}

export async function updateQuestion(id, payload) {
  const existing = await questionRepository.findByLegacyMongoId(id, {
    includeAnswerFields: true,
  });
  if (!existing) {
    throw notFound(`Question ${id} not found`);
  }

  const { pgSubjectId, pgTopicId } = await validateQuestionParentRefs(payload);
  const updated = await questionRepository.updateById(existing.id, {
    ...payload,
    subjectId: pgSubjectId,
    topicId: pgTopicId,
  });
  return serializeQuestionForRole(updated, ROLES.ADMIN);
}

export async function deleteQuestion(id) {
  const existing = await questionRepository.findByLegacyMongoId(id);
  if (!existing) {
    throw notFound(`Question ${id} not found`);
  }
  await questionRepository.deleteById(existing.id);
}
