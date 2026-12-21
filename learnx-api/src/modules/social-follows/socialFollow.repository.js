import { resolvePgExecutor } from '../../utils/pgRepositoryUtils.js';
import { assertUuid } from '../../utils/uuid.js';
import { ROLES } from '../identity/identity.constants.js';

const CONNECTION_DIRECTIONS = {
  followers: {
    filterColumn: 'sf.following_id',
    peerColumn: 'sf.follower_id',
  },
  following: {
    filterColumn: 'sf.follower_id',
    peerColumn: 'sf.following_id',
  },
};

export async function insertFollowRelation(
  { followerPgId, followingPgId },
  { executor } = {}
) {
  assertUuid(followerPgId, 'followerPgId');
  assertUuid(followingPgId, 'followingPgId');
  const db = resolvePgExecutor(executor);
  await db.query(
    `
      INSERT INTO student_follows (follower_id, following_id)
      VALUES ($1::uuid, $2::uuid)
      ON CONFLICT (follower_id, following_id) DO NOTHING
    `,
    [followerPgId, followingPgId]
  );
}

export async function deleteFollowRelation(
  { followerPgId, followingPgId },
  { executor } = {}
) {
  assertUuid(followerPgId, 'followerPgId');
  assertUuid(followingPgId, 'followingPgId');
  const db = resolvePgExecutor(executor);
  await db.query(
    `
      DELETE FROM student_follows
      WHERE follower_id = $1::uuid
        AND following_id = $2::uuid
    `,
    [followerPgId, followingPgId]
  );
}

export async function countActiveStudentFollowStats(studentPgId, { executor } = {}) {
  assertUuid(studentPgId, 'studentPgId');
  const db = resolvePgExecutor(executor);
  const result = await db.query(
    `
      SELECT
        (
          SELECT COUNT(*)::int
          FROM student_follows sf
          INNER JOIN users f ON f.id = sf.follower_id
          WHERE sf.following_id = $1::uuid
            AND f.role = $2
            AND f.blocked = FALSE
        ) AS "followersCount",
        (
          SELECT COUNT(*)::int
          FROM student_follows sf
          INNER JOIN users fg ON fg.id = sf.following_id
          WHERE sf.follower_id = $1::uuid
            AND fg.role = $2
            AND fg.blocked = FALSE
        ) AS "followingCount"
    `,
    [studentPgId, ROLES.STUDENT]
  );

  return {
    followersCount: Number(result.rows[0]?.followersCount ?? 0),
    followingCount: Number(result.rows[0]?.followingCount ?? 0),
  };
}

export async function listFollowConnections(
  { targetPgId, viewerPgId, direction, limit = 20, cursor = null },
  { executor } = {}
) {
  assertUuid(targetPgId, 'targetPgId');
  assertUuid(viewerPgId, 'viewerPgId');

  const config = CONNECTION_DIRECTIONS[direction];
  if (!config) {
    throw new Error(`Unsupported follow connection direction: ${direction}`);
  }

  const db = resolvePgExecutor(executor);
  const params = [targetPgId, viewerPgId, ROLES.STUDENT];
  const conditions = [
    `${config.filterColumn} = $1::uuid`,
    'u.role = $3',
    'u.blocked = FALSE',
  ];

  if (cursor) {
    params.push(cursor.createdAt, cursor.id);
    conditions.push(`(sf.created_at, ${config.peerColumn}) < ($4::timestamptz, $5::uuid)`);
  }

  params.push(limit + 1);
  const limitParamIndex = params.length;

  const result = await db.query(
    `
      SELECT
        u.id,
        u.legacy_mongo_id AS "legacyMongoId",
        u.username,
        u.name,
        u.bio,
        sf.created_at AS "followedAt",
        (u.id = $2::uuid) AS "isOwnProfile",
        CASE
          WHEN u.id = $2::uuid THEN FALSE
          ELSE EXISTS (
            SELECT 1
            FROM student_follows viewer_sf
            WHERE viewer_sf.follower_id = $2::uuid
              AND viewer_sf.following_id = u.id
          )
        END AS "isFollowing"
      FROM student_follows sf
      INNER JOIN users u ON u.id = ${config.peerColumn}
      WHERE ${conditions.join(' AND ')}
      ORDER BY sf.created_at DESC, ${config.peerColumn} DESC
      LIMIT $${limitParamIndex}
    `,
    params
  );

  return result.rows;
}

export const socialFollowRepository = {
  insertFollowRelation,
  deleteFollowRelation,
  countActiveStudentFollowStats,
  listFollowConnections,
};
