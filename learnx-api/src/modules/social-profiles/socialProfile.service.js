import { notFound } from '../../utils/ApiError.js';
import { decodeSearchCursor, encodeSearchCursor } from '../../utils/socialCursor.js';
import { toStudentProfileResponse, toStudentSearchItem } from './socialProfile.mapper.js';
import { socialProfileRepository } from './socialProfile.repository.js';

export async function getOwnStudentProfile(viewerPgId) {
  const row = await socialProfileRepository.findActiveStudentProfileByPgId(viewerPgId, viewerPgId);
  if (!row) {
    throw notFound('Student not found');
  }
  return toStudentProfileResponse(row);
}

export async function updateOwnStudentProfile(viewerPgId, updates) {
  const row = await socialProfileRepository.updateActiveStudentProfileByPgId(viewerPgId, updates);
  if (!row) {
    throw notFound('Student not found');
  }
  return toStudentProfileResponse(row);
}

export async function getPublicStudentProfile(targetExternalId, viewerPgId) {
  const row = await socialProfileRepository.findActiveStudentProfileByExternalId(
    targetExternalId,
    viewerPgId
  );
  if (!row) {
    throw notFound('Student not found');
  }
  return toStudentProfileResponse(row);
}

export async function searchStudentProfiles({ viewerPgId, q, limit = 15, cursor }) {
  const decodedCursor = decodeSearchCursor(cursor);
  const rows = await socialProfileRepository.searchActiveStudentProfiles({
    viewerPgId,
    q,
    limit,
    cursor: decodedCursor,
  });

  const hasNextPage = rows.length > limit;
  const pageRows = hasNextPage ? rows.slice(0, limit) : rows;
  const last = pageRows.at(-1);

  return {
    items: pageRows.map(toStudentSearchItem),
    nextCursor:
      hasNextPage && last
        ? encodeSearchCursor({ sortKey: last.username.toLowerCase(), id: last.id })
        : null,
    hasNextPage,
  };
}
