import { badRequest } from './ApiError.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Checks whether a value is a valid RFC-compliant UUID string for PostgreSQL entities.
 * Kept intentionally separate from MongoDB ObjectId validation (`objectId.js`).
 */
export function isValidUuid(value) {
  return typeof value === 'string' && UUID_REGEX.test(value);
}

/**
 * Validates a PostgreSQL UUID identifier and throws a 400 ApiError if malformed.
 */
export function assertUuid(value, label = 'id') {
  if (!isValidUuid(value)) {
    throw badRequest(`Invalid ${label}: must be a valid UUID`);
  }
  return value;
}
