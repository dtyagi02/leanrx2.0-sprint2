import { asyncHandler } from '../../utils/asyncHandler.js';
import { computeStudentAnalytics } from './analytics.service.js';

export const getMyAnalytics = asyncHandler(async (req, res) => {
  const analytics = await computeStudentAnalytics(req.user.id);
  res.status(200).json(analytics);
});

