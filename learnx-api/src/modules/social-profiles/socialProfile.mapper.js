import { getExternalUserId } from '../identity/identity.mapper.js';

/**
 * Formats a PostgreSQL student profile row into the public profile API shape.
 * Never exposes password hashes, token versions, or blocked flags.
 */
export function toStudentProfileResponse(row) {
  if (!row) return null;
  return {
    id: getExternalUserId(row),
    username: row.username,
    name: row.name ?? '',
    bio: row.bio ?? '',
    role: row.role,
    followersCount: Number(row.followersCount ?? 0),
    followingCount: Number(row.followingCount ?? 0),
    postsCount: Number(row.postsCount ?? 0),
    isOwnProfile: Boolean(row.isOwnProfile),
    isFollowing: Boolean(row.isFollowing),
    createdAt: row.createdAt,
  };
}

/**
 * Formats a PostgreSQL student search item into the public search summary shape.
 */
export function toStudentSearchItem(row) {
  if (!row) return null;
  return {
    id: getExternalUserId(row),
    username: row.username,
    name: row.name ?? '',
    bio: row.bio ?? '',
    role: row.role,
    followersCount: Number(row.followersCount ?? 0),
    followingCount: Number(row.followingCount ?? 0),
    isOwnProfile: Boolean(row.isOwnProfile),
    isFollowing: Boolean(row.isFollowing),
  };
}
