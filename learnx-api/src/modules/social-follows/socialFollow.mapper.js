import { getExternalUserId } from '../identity/identity.mapper.js';

/**
 * Formats a PostgreSQL follower or following connection row into the public API contract.
 */
export function toFollowConnectionItem(row) {
  if (!row) return null;
  return {
    id: getExternalUserId(row),
    username: row.username,
    name: row.name ?? '',
    bio: row.bio ?? '',
    isFollowing: Boolean(row.isFollowing),
    isOwnProfile: Boolean(row.isOwnProfile),
    followedAt: row.followedAt,
  };
}

/**
 * Formats a follow/unfollow mutation response into the public API contract.
 */
export function toFollowMutationResponse({
  followingStudentId,
  following,
  followersCount,
  followingCount,
}) {
  return {
    followingStudentId,
    following: Boolean(following),
    followersCount: Number(followersCount ?? 0),
    followingCount: Number(followingCount ?? 0),
  };
}
