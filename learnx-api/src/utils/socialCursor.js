import { badRequest } from './ApiError.js';
import { isValidUuid } from './uuid.js';

function encodeBase64Url(obj) {
  return Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
}

function decodeBase64UrlObject(rawCursor) {
  if (typeof rawCursor !== 'string' || !rawCursor.trim()) {
    throw badRequest('Invalid pagination cursor');
  }
  try {
    const json = Buffer.from(rawCursor.trim(), 'base64url').toString('utf8');
    const parsed = JSON.parse(json);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Cursor must be a JSON object');
    }
    return parsed;
  } catch {
    throw badRequest('Invalid pagination cursor');
  }
}

/**
 * Encodes a chronological keyset cursor ({ createdAt, id }) as Base64url JSON.
 */
export function encodeChronologicalCursor({ createdAt, id }) {
  const isoString =
    createdAt instanceof Date
      ? Number.isNaN(createdAt.getTime())
        ? null
        : createdAt.toISOString()
      : typeof createdAt === 'string' && !Number.isNaN(new Date(createdAt).getTime())
        ? createdAt
        : null;
  if (!isoString || !isValidUuid(id)) {
    throw new Error('Cannot encode chronological cursor with invalid createdAt or id');
  }
  return encodeBase64Url({ createdAt: isoString, id });
}

/**
 * Decodes and strictly validates a chronological keyset cursor ({ createdAt, id }).
 */
export function decodeChronologicalCursor(rawCursor) {
  if (rawCursor === undefined || rawCursor === null || rawCursor === '') {
    return null;
  }
  const parsed = decodeBase64UrlObject(rawCursor);
  const keys = Object.keys(parsed);
  if (keys.length !== 2 || typeof parsed.createdAt !== 'string' || !isValidUuid(parsed.id)) {
    throw badRequest('Invalid pagination cursor');
  }
  const parsedDate = new Date(parsed.createdAt);
  if (Number.isNaN(parsedDate.getTime())) {
    throw badRequest('Invalid pagination cursor');
  }
  return {
    createdAt: parsed.createdAt,
    id: parsed.id,
  };
}

/**
 * Encodes a student discovery search keyset cursor ({ sortKey, id }).
 */
export function encodeSearchCursor({ sortKey, id }) {
  if (typeof sortKey !== 'string' || !sortKey.trim() || !isValidUuid(id)) {
    throw new Error('Cannot encode search cursor with invalid sortKey or id');
  }
  return encodeBase64Url({ sortKey: sortKey.trim().toLowerCase(), id });
}

/**
 * Decodes and strictly validates a student discovery keyset cursor ({ sortKey, id }).
 */
export function decodeSearchCursor(rawCursor) {
  if (rawCursor === undefined || rawCursor === null || rawCursor === '') {
    return null;
  }
  const parsed = decodeBase64UrlObject(rawCursor);
  const keys = Object.keys(parsed);
  if (
    keys.length !== 2 ||
    typeof parsed.sortKey !== 'string' ||
    !parsed.sortKey.trim() ||
    !isValidUuid(parsed.id)
  ) {
    throw badRequest('Invalid pagination cursor');
  }
  return {
    sortKey: parsed.sortKey.trim().toLowerCase(),
    id: parsed.id,
  };
}
