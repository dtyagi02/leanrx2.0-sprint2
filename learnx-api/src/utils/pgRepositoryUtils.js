import crypto from 'node:crypto';
import { getPgPool } from '../config/postgres.js';
import { badRequest, conflict, notFound } from './ApiError.js';

export function resolvePgExecutor(executor) {
  return executor ?? getPgPool();
}

export function allocateTransitionalMongoId() {
  return crypto.randomBytes(12).toString('hex');
}

export function getExternalEntityId(entity) {
  if (!entity) return undefined;
  return entity.legacyMongoId || entity.id;
}

export function escapeSqlLikePattern(value) {
  return String(value ?? '').replace(/[\\%_]/g, '\\$&');
}

/**
 * Translates PostgreSQL constraint errors into clean domain ApiErrors without
 * exposing raw SQL constraint names or internals to API callers.
 */
export function translatePgConstraintError(err, uniqueMessages = {}) {
  if (!err || !err.code) {
    return err;
  }

  if (err.code === '23505') {
    const constraint = String(err.constraint || '');
    for (const [needle, message] of Object.entries(uniqueMessages)) {
      if (constraint.includes(needle)) {
        return conflict(message);
      }
    }
    if (constraint.includes('legacy_mongo_id')) {
      return conflict('A record with that legacy MongoDB ID already exists');
    }
    return conflict('A record with these values already exists');
  }

  if (err.code === '23503') {
    const constraint = String(err.constraint || '');
    if (constraint.includes('fk_questions_topic_subject')) {
      return badRequest('Topic does not belong to the specified subject');
    }
    return notFound('Referenced parent record was not found');
  }

  if (err.code === '23514' || err.code === '22P02') {
    return badRequest('Invalid field value');
  }

  return err;
}
