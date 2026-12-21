import { getExternalEntityId } from '../../utils/pgRepositoryUtils.js';

export function mapSubjectRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    legacyMongoId: row.legacy_mongo_id ?? null,
    name: row.name,
    description: row.description ?? '',
    image: row.image ?? null,
    difficulty: row.difficulty ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toSubjectResponse(subject) {
  if (!subject) return null;
  return {
    id: getExternalEntityId(subject),
    name: subject.name,
    description: subject.description ?? '',
    image: subject.image ?? null,
    difficulty: subject.difficulty ?? null,
    createdAt: subject.createdAt,
    updatedAt: subject.updatedAt,
  };
}
