import { getExternalEntityId } from '../../utils/pgRepositoryUtils.js';

export function mapResourceRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    legacyMongoId: row.legacy_mongo_id ?? null,
    topicId: row.topic_id,
    topicLegacyMongoId: row.topic_legacy_mongo_id ?? null,
    title: row.title,
    description: row.description ?? '',
    type: row.type ?? null,
    url: row.url,
    estimatedMinutes: row.estimated_minutes == null ? null : Number(row.estimated_minutes),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toResourceResponse(resource) {
  if (!resource) return null;
  return {
    id: getExternalEntityId(resource),
    topicId: resource.topicLegacyMongoId || resource.topicId,
    title: resource.title,
    description: resource.description ?? '',
    type: resource.type ?? null,
    url: resource.url,
    estimatedMinutes: resource.estimatedMinutes ?? null,
    createdAt: resource.createdAt,
    updatedAt: resource.updatedAt,
  };
}
