/**
 * Maps a raw PostgreSQL `users` table row into a domain identity record.
 * `id` is the canonical PostgreSQL UUID primary key.
 * `legacyMongoId` stores the 24-hex ObjectId compatibility bridge used by
 * unmigrated MongoDB business collections during Phases 2-5.
 */
export function mapUserRow(row, { includePasswordHash = false } = {}) {
  if (!row) {
    return null;
  }

  const user = {
    id: row.id,
    legacyMongoId: row.legacy_mongo_id ?? null,
    username: row.username,
    name: row.name ?? '',
    bio: row.bio ?? '',
    role: row.role,
    canModerateSocial: Boolean(row.can_moderate_social),
    blocked: Boolean(row.blocked),
    tokenVersion: Number(row.token_version ?? 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };

  if (includePasswordHash) {
    user.passwordHash = row.password_hash;
  }

  return user;
}

/**
 * Returns the external/studentId identifier expected by existing REST consumers
 * and unmigrated MongoDB collections (`legacyMongoId` while Mongo domains are
 * active, falling back to PostgreSQL UUID if null).
 */
export function getExternalUserId(user) {
  if (!user) return undefined;
  return user.legacyMongoId || user.id;
}

/**
 * Maps a PostgreSQL identity record (or request user context) to the exact
 * public auth JSON contract expected by LearnX frontends and REST clients.
 */
export function toAuthResponse(user, { includeModerationCapability = false } = {}) {
  const response = {
    id: getExternalUserId(user),
    username: user.username,
    name: user.name,
    role: user.role,
  };
  if (includeModerationCapability && user.role === 'ADMIN') {
    response.canModerateSocial = Boolean(user.canModerateSocial);
  }
  return response;
}

/**
 * Attaches PostgreSQL canonical identity (`pgId`) alongside the transitional
 * `id` (`legacyMongoId || id`) onto `req.user` so unmigrated MongoDB modules
 * (`enrollments`, `progress`, `quiz-attempts`, `analytics`) continue reading
 * `req.user.id` cleanly without dual writes.
 */
export function toAuthenticatedUser(user) {
  if (!user) return null;
  return {
    id: getExternalUserId(user),
    pgId: user.id,
    legacyMongoId: user.legacyMongoId ?? null,
    username: user.username,
    name: user.name,
    role: user.role,
    canModerateSocial: Boolean(user.canModerateSocial),
    blocked: Boolean(user.blocked),
    tokenVersion: Number(user.tokenVersion ?? 0),
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}
