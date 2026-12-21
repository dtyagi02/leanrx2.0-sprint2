import { badRequest, notFound } from '../../utils/ApiError.js';
import { withPgTransaction } from '../../utils/postgresTransaction.js';
import { decodeChronologicalCursor, encodeChronologicalCursor } from '../../utils/socialCursor.js';
import { getExternalUserId } from '../identity/identity.mapper.js';
import { socialProfileRepository } from '../social-profiles/socialProfile.repository.js';
import { toFollowConnectionItem, toFollowMutationResponse } from './socialFollow.mapper.js';
import { socialFollowRepository } from './socialFollow.repository.js';

async function mutateFollowRelation({ viewerPgId, targetExternalId, shouldFollow }) {
  return withPgTransaction(async (client) => {
    const target = await socialProfileRepository.findActiveStudentProfileByExternalId(
      targetExternalId,
      viewerPgId,
      { executor: client }
    );

    if (!target) {
      throw notFound('Student not found');
    }

    if (target.id === viewerPgId) {
      throw badRequest('You cannot follow yourself');
    }

    if (shouldFollow) {
      await socialFollowRepository.insertFollowRelation(
        { followerPgId: viewerPgId, followingPgId: target.id },
        { executor: client }
      );
    } else {
      await socialFollowRepository.deleteFollowRelation(
        { followerPgId: viewerPgId, followingPgId: target.id },
        { executor: client }
      );
    }

    const stats = await socialFollowRepository.countActiveStudentFollowStats(target.id, {
      executor: client,
    });

    return toFollowMutationResponse({
      followingStudentId: getExternalUserId(target),
      following: shouldFollow,
      followersCount: stats.followersCount,
      followingCount: stats.followingCount,
    });
  });
}

async function listConnectionsByDirection({
  viewerPgId,
  targetExternalId,
  direction,
  limit = 20,
  cursor,
}) {
  const decodedCursor = decodeChronologicalCursor(cursor);
  const target = await socialProfileRepository.findActiveStudentProfileByExternalId(
    targetExternalId,
    viewerPgId
  );

  if (!target) {
    throw notFound('Student not found');
  }

  const rows = await socialFollowRepository.listFollowConnections({
    targetPgId: target.id,
    viewerPgId,
    direction,
    limit,
    cursor: decodedCursor,
  });

  const hasNextPage = rows.length > limit;
  const pageRows = hasNextPage ? rows.slice(0, limit) : rows;
  const last = pageRows.at(-1);

  return {
    items: pageRows.map(toFollowConnectionItem),
    nextCursor:
      hasNextPage && last
        ? encodeChronologicalCursor({ createdAt: last.followedAt, id: last.id })
        : null,
    hasNextPage,
  };
}

export async function followStudentByExternalId({ viewerPgId, targetExternalId }) {
  return mutateFollowRelation({ viewerPgId, targetExternalId, shouldFollow: true });
}

export async function unfollowStudentByExternalId({ viewerPgId, targetExternalId }) {
  return mutateFollowRelation({ viewerPgId, targetExternalId, shouldFollow: false });
}

export async function listStudentFollowers({ viewerPgId, targetExternalId, limit, cursor }) {
  return listConnectionsByDirection({
    viewerPgId,
    targetExternalId,
    direction: 'followers',
    limit,
    cursor,
  });
}

export async function listStudentFollowing({ viewerPgId, targetExternalId, limit, cursor }) {
  return listConnectionsByDirection({
    viewerPgId,
    targetExternalId,
    direction: 'following',
    limit,
    cursor,
  });
}
