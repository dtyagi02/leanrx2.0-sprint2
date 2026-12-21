import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  createQuestion,
  deleteQuestion,
  getQuestionById,
  listQuestions,
  updateQuestion,
} from './question.service.js';

export const getAll = asyncHandler(async (req, res) => {
  const questions = await listQuestions(
    {
      ...(req.validatedQuery || {}),
      enrolledSubjectIds: req.enrolledSubjectIds,
    },
    req.user.role
  );
  res.status(200).json(questions);
});

export const getById = asyncHandler(async (req, res) => {
  const question = await getQuestionById(req.params.id, req.user.role);
  res.status(200).json(question);
  
});

export const create = asyncHandler(async (req, res) => {
  const created = await createQuestion(req.body);
  res.status(201).json(created);
});

export const update = asyncHandler(async (req, res) => {
  const updated = await updateQuestion(req.params.id, req.body);
  res.status(200).json(updated);
});

export const remove = asyncHandler(async (req, res) => {
  await deleteQuestion(req.params.id);
  res.status(204).send();
});
