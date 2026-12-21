import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  createCommentReply,
  createPostComment,
  listPostComments,
  softDeleteDiscussionComment,
  updateDiscussionComment,
} from './socialComment.service.js';
import {
  createDiscussionPost,
  getDiscussionPostById,
  likeDiscussionPost,
  listDiscussionPosts,
  softDeleteDiscussionPost,
  unlikeDiscussionPost,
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
  const { feed, subjectId, authorId, q, limit, cursor } = req.validatedQuery;
  const result = await listDiscussionPosts({
    viewerPgId: req.user.pgId,
    feed,
    subjectId,
    authorId,
    q,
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

export const getPostComments = asyncHandler(async (req, res) => {
  const { limit, cursor } = req.validatedQuery;
  const result = await listPostComments({
    postId: req.params.postId,
    viewerPgId: req.user.pgId,
    limit,
    cursor,
  });
  res.json(result);
});

export const createComment = asyncHandler(async (req, res) => {
  const created = await createPostComment({
    postId: req.params.postId,
    parentCommentId: req.body.parentCommentId ?? null,
    viewerPgId: req.user.pgId,
    body: req.body.body,
  });
  res.status(201).json(created);
});

export const createReply = asyncHandler(async (req, res) => {
  const created = await createCommentReply({
    commentId: req.params.commentId,
    viewerPgId: req.user.pgId,
    body: req.body.body,
  });
  res.status(201).json(created);
});

export const patchComment = asyncHandler(async (req, res) => {
  const updated = await updateDiscussionComment({
    commentId: req.params.commentId,
    viewerPgId: req.user.pgId,
    body: req.body.body,
  });
  res.json(updated);
});

export const deleteComment = asyncHandler(async (req, res) => {
  const deleted = await softDeleteDiscussionComment({
    commentId: req.params.commentId,
    viewerPgId: req.user.pgId,
  });
  res.json(deleted);
});

export const likePost = asyncHandler(async (req, res) => {
  const result = await likeDiscussionPost({
    postId: req.params.postId,
    viewerPgId: req.user.pgId,
  });
  res.json(result);
});

export const unlikePost = asyncHandler(async (req, res) => {
  const result = await unlikeDiscussionPost({
    postId: req.params.postId,
    viewerPgId: req.user.pgId,
  });
  res.json(result);
});
