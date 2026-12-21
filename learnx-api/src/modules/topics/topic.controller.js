import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  createTopic,
  deleteTopicCascade,
  getTopicById,
  listTopics,
  updateTopic,
} from './topic.service.js';

export const getAll = asyncHandler(async (req, res) => {
  const topics = await listTopics({
    ...(req.validatedQuery || {}),
    enrolledSubjectIds: req.enrolledSubjectIds,
  });
  res.status(200).json(topics);
});

export const getById = asyncHandler(async (req, res) => {
  const topic = await getTopicById(req.params.id);
  res.status(200).json(topic);
});

export const create = asyncHandler(async (req, res) => {
  const created = await createTopic(req.body);
  res.status(201).json(created);
});

export const update = asyncHandler(async (req, res) => {
  const updated = await updateTopic(req.params.id, req.body);
  res.status(200).json(updated);
});

export const remove = asyncHandler(async (req, res) => {
  await deleteTopicCascade(req.params.id);
  res.status(204).send();
});
