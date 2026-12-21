import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { ROLES } from '../modules/identity/identity.constants.js';
import {
  resolveUserFromJwtPayload,
  toAuthenticatedUser,
} from '../modules/identity/identity.service.js';
import { forbidden, unauthorized } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

function extractToken(req) {
  const cookieToken = req.cookies?.[env.COOKIE_NAME];
  if (cookieToken) return cookieToken;

  const authHeader = req.get('authorization');
  if (authHeader?.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return null;
}

/*
 * Verifies the JWT cookie (or Bearer token) and loads the live user record from
 * PostgreSQL on every request so blocked accounts or bumped tokenVersions are
 * rejected immediately rather than waiting for token expiration.
 */
export const requireAuth = asyncHandler(async (req, res, next) => {
  const token = extractToken(req);
  if (!token) {
    throw unauthorized('Authentication required');
  }

  let payload;
  try {
    payload = jwt.verify(token, env.JWT_SECRET);
  } catch {
    throw unauthorized('Invalid or expired session');
  }

  const user = await resolveUserFromJwtPayload(payload);
  if (!user || user.tokenVersion !== payload.tokenVersion) {
    res.clearCookie(env.COOKIE_NAME, { path: '/' });
    throw unauthorized('Session is no longer valid');
  }

  if (user.blocked) {
    res.clearCookie(env.COOKIE_NAME, { path: '/' });
    throw forbidden('access denied from the admin');
  }

  req.user = toAuthenticatedUser(user);
  next();
});

/**
 * Restricts route access to one or more roles (e.g. 'ADMIN', 'STUDENT').
 */
export function requireRole(...roles) {
  const allowed = new Set(roles);
  return (req, _res, next) => {
    if (!req.user) {
      return next(unauthorized('Authentication required'));
    }
    if (!allowed.has(req.user.role)) {
      return next(forbidden('Insufficient permissions'));
    }
    return next();
  };
}

/**
 * Restricts route access to the single designated social moderator
 * (`ADMIN` role + live `can_moderate_social = TRUE` loaded from PostgreSQL
 * by `requireAuth`, plus non-blocked status). Never trusts client input or JWT
 * capability claims alone.
 */
export function requireModerationCapability() {
  return (req, _res, next) => {
    if (!req.user) {
      return next(unauthorized('Authentication required'));
    }
    if (req.user.blocked) {
      return next(forbidden('access denied from the admin'));
    }
    if (req.user.role !== ROLES.ADMIN || !req.user.canModerateSocial) {
      return next(forbidden('Insufficient moderation permissions'));
    }
    return next();
  };
}
