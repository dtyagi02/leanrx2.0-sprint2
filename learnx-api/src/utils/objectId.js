import { badRequest } from './ApiError.js';

const OBJECT_ID_HEX_REGEX = /^[0-9a-f]{24}$/;

/**
 * Checks whether a value is a strict lowercase 24-character hexadecimal compatibility ID.
 * Dependency-free replacement preserving legacy MongoDB ObjectId string contracts.
 */
export function isValidObjectId(value) {
  return typeof value === 'string' && OBJECT_ID_HEX_REGEX.test(value);
}

/**
 * Validates an identifier and throws a 400 ApiError if malformed.
 */
export function assertObjectId(value, label = 'id') {
  if (!isValidObjectId(value)) {
    throw badRequest(`Invalid ${label}: must be a valid ObjectId`);
  }
  return value;
}
