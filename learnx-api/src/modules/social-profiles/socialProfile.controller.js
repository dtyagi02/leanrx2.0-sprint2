import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  getOwnStudentProfile,
  getPublicStudentProfile,
  searchStudentProfiles,
  updateOwnStudentProfile,
} from './socialProfile.service.js';

export const getMyProfile = asyncHandler(async (req, res) => {
  const profile = await getOwnStudentProfile(req.user.pgId);
  res.json(profile);
});

export const patchMyProfile = asyncHandler(async (req, res) => {
  const profile = await updateOwnStudentProfile(req.user.pgId, req.body);
  res.json(profile);
});

export const searchProfiles = asyncHandler(async (req, res) => {
  const { q, limit, cursor } = req.validatedQuery;
  const result = await searchStudentProfiles({
    viewerPgId: req.user.pgId,
    q,
    limit,
    cursor,
  });
  res.json(result);
});

export const getStudentProfile = asyncHandler(async (req, res) => {
  const profile = await getPublicStudentProfile(req.params.studentId, req.user.pgId);
  res.json(profile);
});
