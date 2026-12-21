import { conflict, notFound } from '../../utils/ApiError.js';
import { allocateTransitionalMongoId } from '../../utils/pgRepositoryUtils.js';
import { subjectRepository } from '../subjects/subject.repository.js';
import { topicRepository } from '../topics/topic.repository.js';
import { toResourceResponse } from './resource.mapper.js';
import { resourceRepository } from './resource.repository.js';

async function findTopicOrThrow(topicExternalId) {
  const topic = await topicRepository.findByLegacyMongoId(topicExternalId);
  if (!topic) {
    throw notFound(`Topic ${topicExternalId} not found`);
  }
  return topic;
}

async function ensureUniqueResourceTitle(topicPgId, title, excludeResourcePgId = null) {
  const duplicate = await resourceRepository.findByTitleInTopicCaseInsensitive(topicPgId, title, {
    excludeId: excludeResourcePgId,
  });
  if (duplicate) {
    throw conflict('A resource with this title already exists in this topic');
  }
}

export async function listResources({ topicId, enrolledSubjectIds } = {}) {
  if (topicId) {
    const topic = await topicRepository.findByLegacyMongoId(topicId);
    if (!topic) return [];
    const items = await resourceRepository.list({ topicId: topic.id });
    return items.map(toResourceResponse);
  }

  if (Array.isArray(enrolledSubjectIds)) {
    if (enrolledSubjectIds.length === 0) return [];
    const subjects = await subjectRepository.findManyByLegacyMongoIds(enrolledSubjectIds);
    const items = await resourceRepository.list({
      enrolledSubjectIds: subjects.map((s) => s.id),
    });
    return items.map(toResourceResponse);
  }

  const items = await resourceRepository.list();
  return items.map(toResourceResponse);
}

export async function getResourceById(id) {
  const resource = await resourceRepository.findByLegacyMongoId(id);
  if (!resource) {
    throw notFound(`Resource ${id} not found`);
  }
  return toResourceResponse(resource);
}

export async function createResource(payload) {
  const topic = await findTopicOrThrow(payload.topicId);
  await ensureUniqueResourceTitle(topic.id, payload.title);

  const created = await resourceRepository.createResource({
    ...payload,
    topicId: topic.id,
    legacyMongoId: allocateTransitionalMongoId(),
  });
  return toResourceResponse(created);
}

export async function updateResource(id, payload) {
  const existing = await resourceRepository.findByLegacyMongoId(id);
  if (!existing) {
    throw notFound(`Resource ${id} not found`);
  }

  const topic = await findTopicOrThrow(payload.topicId);
  await ensureUniqueResourceTitle(topic.id, payload.title, existing.id);

  const updated = await resourceRepository.updateById(existing.id, {
    ...payload,
    topicId: topic.id,
  });
  return toResourceResponse(updated);
}

export async function deleteResource(id) {
  const existing = await resourceRepository.findByLegacyMongoId(id);
  if (!existing) {
    throw notFound(`Resource ${id} not found`);
  }
  await resourceRepository.deleteById(existing.id);
}
