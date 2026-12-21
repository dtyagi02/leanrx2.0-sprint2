import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { conflict, forbidden, unauthorized } from '../../utils/ApiError.js';
import { isValidObjectId } from '../../utils/objectId.js';
import { allocateTransitionalMongoId } from '../../utils/pgRepositoryUtils.js';
import { isValidUuid } from '../../utils/uuid.js';
import { AUTH_COOKIE_MAX_AGE_MS, BCRYPT_ROUNDS, ROLES } from './identity.constants.js';
import { toAuthenticatedUser, toAuthResponse } from './identity.mapper.js';
import { identityRepository } from './identity.repository.js';

export { allocateTransitionalMongoId, toAuthenticatedUser, toAuthResponse };

export function getAuthCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    path: '/',
    maxAge: AUTH_COOKIE_MAX_AGE_MS,
  };
}

/**
 * Issues a signed JWT for an authenticated PostgreSQL identity.
 * During Phases 2-5 while unmigrated MongoDB business collections reference
 * `studentId` as ObjectId, `sub` carries the mapped 24-hex ObjectId
 * (`legacyMongoId`) and `pgUserId` carries the canonical PostgreSQL UUID.
 */
export function issueAuthToken(user) {
  const pgUserId = user.pgId || user.id;
  const legacyMongoId = user.legacyMongoId ?? null;
  const sub = legacyMongoId || pgUserId;

  return jwt.sign(
    {
      sub,
      pgUserId,
      role: user.role,
      tokenVersion: user.tokenVersion,
    },
    env.JWT_SECRET,
    { expiresIn: env.JWT_EXPIRES_IN }
  );
}

// Transitional 24-hex compatibility ID allocation lives cleanly in pgRepositoryUtils.js

/**
 * Resolves a live PostgreSQL user from a verified JWT payload, supporting both
 * post-cutover tokens (`pgUserId` UUID claim) and pre-cutover MongoDB-issued
 * tokens (`sub` ObjectId claim).
 */
export async function resolveUserFromJwtPayload(payload) {
  if (!payload) {
    return null;
  }

  if (payload.pgUserId !== undefined) {
    if (!isValidUuid(payload.pgUserId)) {
      return null;
    }
    const user = await identityRepository.findById(payload.pgUserId);
    if (!user) {
      return null;
    }
    if (
      user.legacyMongoId &&
      payload.sub &&
      payload.sub !== user.id &&
      payload.sub !== user.legacyMongoId
    ) {
      return null;
    }
    return user;
  }

  if (isValidUuid(payload.sub)) {
    return identityRepository.findById(payload.sub);
  }
  if (isValidObjectId(payload.sub)) {
    return identityRepository.findByLegacyMongoId(payload.sub);
  }
  return null;
}

/**
 * Registers a new STUDENT account in PostgreSQL. Public registration never
 * accepts client-supplied roles.
 */
export async function registerStudent({ name, username, password }) {
  const normalizedUsername = username.trim().toLowerCase();
  const exists = await identityRepository.existsByUsername(normalizedUsername);
  if (exists) {
    throw conflict('An account with that username already exists');
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const user = await identityRepository.createUser({
    name: name.trim(),
    username: normalizedUsername,
    passwordHash,
    role: ROLES.STUDENT,
    legacyMongoId: allocateTransitionalMongoId(),
  });

  return toAuthResponse(user);
}

/**
 * Verifies username/password against PostgreSQL and denies blocked accounts.
 */
export async function authenticateUser({ username, password }) {
  const normalizedUsername = username.trim().toLowerCase();
  const user = await identityRepository.findByUsername(normalizedUsername, {
    includePasswordHash: true,
  });

  if (!user) {
    throw unauthorized('Invalid credentials');
  }

  const matches = await bcrypt.compare(password, user.passwordHash);
  if (!matches) {
    throw unauthorized('Invalid credentials');
  }

  if (user.blocked) {
    throw forbidden('access denied from the admin');
  }

  return user;
}

/**
 * Server-side logout revocation: increments `token_version` in PostgreSQL so
 * any captured JWT for the same session is rejected immediately.
 */
export async function revokeSessionFromToken(token) {
  if (!token) {
    return;
  }

  try {
    const payload = jwt.verify(token, env.JWT_SECRET);
    if (payload?.pgUserId && isValidUuid(payload.pgUserId)) {
      await identityRepository.incrementTokenVersionById(payload.pgUserId);
      return;
    }
    if (isValidUuid(payload?.sub)) {
      await identityRepository.incrementTokenVersionById(payload.sub);
      return;
    }
    if (isValidObjectId(payload?.sub)) {
      await identityRepository.incrementTokenVersionByLegacyMongoId(payload.sub);
    }
  } catch {
    // Expired or malformed tokens are ignored so logout remains idempotent.
  }
}
