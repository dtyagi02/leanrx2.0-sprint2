import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  createResource,
  deleteResource,
  getResourceById,
  listResources,
  updateResource,
} from './resource.service.js';

export const getAll = asyncHandler(async (req, res) => {
  const resources = await listResources({
    ...(req.validatedQuery || {}),
    enrolledSubjectIds: req.enrolledSubjectIds,
  });
  res.status(200).json(resources);
});

export const getById = asyncHandler(async (req, res) => {
  const resource = await getResourceById(req.params.id);
  res.status(200).json(resource);
});

export const create = asyncHandler(async (req, res) => {
  const created = await createResource(req.body);
  res.status(201).json(created);
});

export const update = asyncHandler(async (req, res) => {
  const updated = await updateResource(req.params.id, req.body);
  res.status(200).json(updated);
});

export const remove = asyncHandler(async (req, res) => {
  await deleteResource(req.params.id);
  res.status(204).send();
});
