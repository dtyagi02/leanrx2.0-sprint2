import { env } from '../../config/env.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  authenticateUser,
  getAuthCookieOptions,
  issueAuthToken,
  registerStudent,
  revokeSessionFromToken,
  toAuthResponse,
} from './identity.service.js';

export const register = asyncHandler(async (req, res) => {
  const created = await registerStudent(req.body);
  res.status(201).json(created);
});

export const login = asyncHandler(async (req, res) => {
  const user = await authenticateUser(req.body);
  const token = issueAuthToken(user);
  res.cookie(env.COOKIE_NAME, token, getAuthCookieOptions());
  res.status(200).json(toAuthResponse(user, { includeModerationCapability: true }));
});

export const me = asyncHandler(async (req, res) => {
  res.status(200).json(toAuthResponse(req.user, { includeModerationCapability: true }));
});

export const logout = asyncHandler(async (req, res) => {
  const cookieToken = req.cookies?.[env.COOKIE_NAME];
  const authHeader = req.get('authorization');
  const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  const token = cookieToken || bearerToken;

  await revokeSessionFromToken(token);

  res.clearCookie(env.COOKIE_NAME, { path: '/' });
  res.status(204).send();
});
