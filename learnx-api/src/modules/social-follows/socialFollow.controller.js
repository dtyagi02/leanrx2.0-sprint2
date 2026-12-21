import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  followStudentByExternalId,
  listStudentFollowers,
  listStudentFollowing,
  unfollowStudentByExternalId,
} from './socialFollow.service.js';

export const followStudent = asyncHandler(async (req, res) => {
  const result = await followStudentByExternalId({
    viewerPgId: req.user.pgId,
    targetExternalId: req.params.studentId,
  });
  res.json(result);
});

export const unfollowStudent = asyncHandler(async (req, res) => {
  const result = await unfollowStudentByExternalId({
    viewerPgId: req.user.pgId,
    targetExternalId: req.params.studentId,
  });
  res.json(result);
});

export const getFollowers = asyncHandler(async (req, res) => {
  const { limit, cursor } = req.validatedQuery;
  const result = await listStudentFollowers({
    viewerPgId: req.user.pgId,
    targetExternalId: req.params.studentId,
    limit,
    cursor,
  });
  res.json(result);
});

export const getFollowing = asyncHandler(async (req, res) => {
  const { limit, cursor } = req.validatedQuery;
  const result = await listStudentFollowing({
    viewerPgId: req.user.pgId,
    targetExternalId: req.params.studentId,
    limit,
    cursor,
  });
  res.json(result);
});
