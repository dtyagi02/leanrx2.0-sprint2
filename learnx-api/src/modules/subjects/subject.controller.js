import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  createSubject,
  deleteSubjectCascade,
  getSubjectById,
  listSubjects,
  setSubjectArchivedStatus,
  updateSubject,
} from './subject.service.js';

function sendSubjectList(res, result) {
  if (!result.paginated) {
    res.set('X-Total-Count', String(result.items.length));
    return res.status(200).json(result.items);
  }

  res.set('X-Total-Count', String(result.pagination.totalItems));
  return res.status(200).json({
    items: result.items,
    pagination: result.pagination,
  });
}

export const getAll = asyncHandler(async (req, res) => {
  const result = await listSubjects(req.validatedQuery || {});
  return sendSubjectList(res, result);
});

export const getAllAdmin = asyncHandler(async (req, res) => {
  const result = await listSubjects({
    ...(req.validatedQuery || {}),
    includeArchived: true,
  });
  return sendSubjectList(res, result);
});

export const getById = asyncHandler(async (req, res) => {
  const subject = await getSubjectById(req.params.id);
  res.status(200).json(subject);
});

export const create = asyncHandler(async (req, res) => {
  const created = await createSubject(req.body);
  res.status(201).json(created);
});

export const update = asyncHandler(async (req, res) => {
  const updated = await updateSubject(req.params.id, req.body);
  res.status(200).json(updated);
});

export const remove = asyncHandler(async (req, res) => {
  await deleteSubjectCascade(req.params.id);
  res.status(204).send();
});

export const setArchive = asyncHandler(async (req, res) => {
  const updated = await setSubjectArchivedStatus(req.params.subjectId, req.body.archived);
  res.status(200).json(updated);
});
