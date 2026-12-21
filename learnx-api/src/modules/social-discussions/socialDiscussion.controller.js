import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  createDiscussionPost,
  getDiscussionPostById,
  listDiscussionPosts,
  softDeleteDiscussionPost,
  updateDiscussionPost,
} from './socialDiscussion.service.js';

export const createPost = asyncHandler(async (req, res) => {
  const created = await createDiscussionPost({
    viewerPgId: req.user.pgId,
    scope: req.body.scope,
    subjectId: req.body.subjectId,
    title: req.body.title,
    body: req.body.body,
  });
  res.status(201).json(created);
});

export const getPosts = asyncHandler(async (req, res) => {
  const { feed, subjectId, limit, cursor } = req.validatedQuery;
  const result = await listDiscussionPosts({
    viewerPgId: req.user.pgId,
    feed,
    subjectId,
    limit,
    cursor,
  });
  res.json(result);
});

export const getPostById = asyncHandler(async (req, res) => {
  const post = await getDiscussionPostById({
    postId: req.params.postId,
    viewerPgId: req.user.pgId,
  });
  res.json(post);
});

export const patchPost = asyncHandler(async (req, res) => {
  const updated = await updateDiscussionPost({
    postId: req.params.postId,
    viewerPgId: req.user.pgId,
    title: req.body.title,
    body: req.body.body,
  });
  res.json(updated);
});

export const deletePost = asyncHandler(async (req, res) => {
  const deleted = await softDeleteDiscussionPost({
    postId: req.params.postId,
    viewerPgId: req.user.pgId,
  });
  res.json(deleted);
});
