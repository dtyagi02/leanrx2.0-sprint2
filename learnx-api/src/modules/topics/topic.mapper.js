import { getExternalEntityId } from '../../utils/pgRepositoryUtils.js';

export function mapTopicRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    legacyMongoId: row.legacy_mongo_id ?? null,
    subjectId: row.subject_id,
    subjectLegacyMongoId: row.subject_legacy_mongo_id ?? null,
    name: row.name,
    description: row.description ?? '',
    order: Number(row.order_index ?? 1),
    difficulty: row.difficulty ?? null,
    estimatedMinutes: row.estimated_minutes == null ? null : Number(row.estimated_minutes),
    prerequisites: row.prerequisites ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toTopicResponse(topic) {
  if (!topic) return null;
  return {
    id: getExternalEntityId(topic),
    subjectId: topic.subjectLegacyMongoId || topic.subjectId,
    name: topic.name,
    description: topic.description ?? '',
    order: topic.order,
    difficulty: topic.difficulty ?? null,
    estimatedMinutes: topic.estimatedMinutes ?? null,
    prerequisites: topic.prerequisites ?? null,
    createdAt: topic.createdAt,
    updatedAt: topic.updatedAt,
  };
}
