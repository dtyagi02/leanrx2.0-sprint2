import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { socialService } from '@shared/services/socialService.js';

export function feedKeyFor({ feed = 'general', subjectId = null } = {}) {
  return feed === 'subject' && subjectId ? `subject:${subjectId}` : 'general';
}

function serializeError(err, fallback = 'Request failed') {
  return {
    message: err?.message || fallback,
    status: err?.status ?? null,
  };
}

export const fetchPostsFeedThunk = createAsyncThunk(
  'social/fetchFeed',
  async ({ feed = 'general', subjectId, limit = 20, cursor = null, append = false }, { rejectWithValue }) => {
    try {
      const page = await socialService.listPosts({ feed, subjectId, limit, cursor });
      return {
        key: feedKeyFor({ feed, subjectId }),
        append,
        ...page,
      };
    } catch (err) {
      return rejectWithValue({
        key: feedKeyFor({ feed, subjectId }),
        append,
        error: serializeError(err, 'Unable to load discussions'),
      });
    }
  }
);

export const createPostThunk = createAsyncThunk(
  'social/createPost',
  async ({ scope, subjectId = null, title, body }, { rejectWithValue }) => {
    try {
      return await socialService.createPost({ scope, subjectId, title, body });
    } catch (err) {
      return rejectWithValue(serializeError(err, 'Unable to publish post'));
    }
  }
);

export const fetchPostByIdThunk = createAsyncThunk(
  'social/fetchPostById',
  async (postId, { rejectWithValue }) => {
    try {
      return await socialService.getPost(postId);
    } catch (err) {
      return rejectWithValue(serializeError(err, 'Unable to load post'));
    }
  }
);

export const updatePostThunk = createAsyncThunk(
  'social/updatePost',
  async ({ postId, title, body }, { rejectWithValue }) => {
    try {
      return await socialService.updatePost(postId, { title, body });
    } catch (err) {
      return rejectWithValue(serializeError(err, 'Unable to update post'));
    }
  }
);

export const deletePostThunk = createAsyncThunk(
  'social/deletePost',
  async (postId, { rejectWithValue }) => {
    try {
      return await socialService.deletePost(postId);
    } catch (err) {
      return rejectWithValue(serializeError(err, 'Unable to delete post'));
    }
  }
);

export const fetchCommentsThunk = createAsyncThunk(
  'social/fetchComments',
  async ({ postId, limit = 20, cursor = null, append = false }, { rejectWithValue }) => {
    try {
      const page = await socialService.listComments(postId, { limit, cursor });
      return { postId, append, ...page };
    } catch (err) {
      return rejectWithValue({
        postId,
        append,
        error: serializeError(err, 'Unable to load comments'),
      });
    }
  }
);

export const createCommentThunk = createAsyncThunk(
  'social/createComment',
  async ({ postId, body }, { rejectWithValue }) => {
    try {
      const comment = await socialService.createComment(postId, { body });
      return { postId, comment };
    } catch (err) {
      return rejectWithValue(serializeError(err, 'Unable to post comment'));
    }
  }
);

export const createReplyThunk = createAsyncThunk(
  'social/createReply',
  async ({ postId, parentCommentId, body }, { rejectWithValue }) => {
    try {
      const reply = await socialService.createReply(parentCommentId, { body });
      return { postId, parentCommentId, reply };
    } catch (err) {
      return rejectWithValue(serializeError(err, 'Unable to post reply'));
    }
  }
);

export const updateCommentThunk = createAsyncThunk(
  'social/updateComment',
  async ({ postId, commentId, parentCommentId = null, body }, { rejectWithValue }) => {
    try {
      const updated = await socialService.updateComment(commentId, { body });
      return { postId, parentCommentId, updated };
    } catch (err) {
      return rejectWithValue({
        postId,
        error: serializeError(err, 'Unable to update comment'),
      });
    }
  }
);

export const deleteCommentThunk = createAsyncThunk(
  'social/deleteComment',
  async ({ postId, commentId, parentCommentId = null }, { rejectWithValue }) => {
    try {
      const deleted = await socialService.deleteComment(commentId);
      return { postId, commentId, parentCommentId, deleted };
    } catch (err) {
      return rejectWithValue({
        postId,
        error: serializeError(err, 'Unable to delete comment'),
      });
    }
  }
);

export const togglePostLikeThunk = createAsyncThunk(
  'social/togglePostLike',
  async ({ postId, nextLiked }, { rejectWithValue }) => {
    try {
      return nextLiked
        ? await socialService.likePost(postId)
        : await socialService.unlikePost(postId);
    } catch (err) {
      return rejectWithValue(serializeError(err, 'Unable to update like'));
    }
  },
  {
    condition: ({ postId }, { getState }) => !getState().social?.likePendingByPostId?.[postId],
  }
);

const initialState = {
  feedsByKey: {},
  commentsByPostId: {},
  commentSnapshots: {},
  likePendingByPostId: {},
  likeSnapshots: {},
  activePost: null,
  activePostLoading: false,
  activePostError: null,
};

function syncUpdatedPostInFeeds(feedsByKey, updatedPost) {
  Object.values(feedsByKey).forEach((entry) => {
    if (!entry?.items) return;
    entry.items = entry.items.map((item) => (item.id === updatedPost.id ? updatedPost : item));
  });
}

function removePostFromFeeds(feedsByKey, postId) {
  Object.values(feedsByKey).forEach((entry) => {
    if (!entry?.items) return;
    entry.items = entry.items.filter((item) => item.id !== postId);
  });
}

function adjustPostCommentsCount(state, postId, delta) {
  if (!postId || !delta) return;
  if (state.activePost?.id === postId) {
    state.activePost.commentsCount = Math.max(0, Number(state.activePost.commentsCount ?? 0) + delta);
  }
  Object.values(state.feedsByKey).forEach((entry) => {
    if (!entry?.items) return;
    entry.items = entry.items.map((item) =>
      item.id === postId
        ? { ...item, commentsCount: Math.max(0, Number(item.commentsCount ?? 0) + delta) }
        : item
    );
  });
}

function findPostLikeState(state, postId) {
  if (state.activePost?.id === postId) {
    return {
      likedByMe: Boolean(state.activePost.likedByMe),
      likesCount: Math.max(0, Number(state.activePost.likesCount ?? 0)),
    };
  }
  for (const entry of Object.values(state.feedsByKey)) {
    const match = entry?.items?.find((item) => item.id === postId);
    if (match) {
      return {
        likedByMe: Boolean(match.likedByMe),
        likesCount: Math.max(0, Number(match.likesCount ?? 0)),
      };
    }
  }
  return null;
}

function applyPostLikeState(state, postId, { likedByMe, likesCount }) {
  if (state.activePost?.id === postId) {
    state.activePost.likedByMe = likedByMe;
    state.activePost.likesCount = likesCount;
  }
  Object.values(state.feedsByKey).forEach((entry) => {
    if (!entry?.items) return;
    entry.items = entry.items.map((item) =>
      item.id === postId ? { ...item, likedByMe, likesCount } : item
    );
  });
}

function applyOptimisticCommentEdit(items, { commentId, parentCommentId, body }) {
  return items.map((comment) => {
    if (!parentCommentId && comment.id === commentId) {
      return { ...comment, body };
    }
    if (parentCommentId && comment.id === parentCommentId) {
      return {
        ...comment,
        replies: (comment.replies || []).map((reply) =>
          reply.id === commentId ? { ...reply, body } : reply
        ),
      };
    }
    return comment;
  });
}

function applyOptimisticCommentDelete(items, { commentId, parentCommentId }) {
  if (parentCommentId) {
    return items
      .map((comment) => {
        if (comment.id !== parentCommentId) return comment;
        const remainingReplies = (comment.replies || []).filter((reply) => reply.id !== commentId);
        return { ...comment, replies: remainingReplies };
      })
      .filter((comment) => !(comment.isDeleted && (comment.replies || []).length === 0));
  }

  return items
    .map((comment) => {
      if (comment.id !== commentId) return comment;
      if ((comment.replies || []).length > 0) {
        return {
          ...comment,
          author: null,
          body: '[deleted]',
          isDeleted: true,
          isAuthor: false,
          canReply: false,
        };
      }
      return null;
    })
    .filter(Boolean);
}

const socialSlice = createSlice({
  name: 'social',
  initialState,
  reducers: {
    resetSocialData: () => initialState,
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchPostsFeedThunk.pending, (state, action) => {
        const key = feedKeyFor(action.meta.arg);
        const current = state.feedsByKey[key] || {
          items: [],
          nextCursor: null,
          hasNextPage: false,
          loading: false,
          loadingMore: false,
          error: null,
        };
        state.feedsByKey[key] = {
          ...current,
          loading: !action.meta.arg?.append,
          loadingMore: Boolean(action.meta.arg?.append),
          error: null,
        };
      })
      .addCase(fetchPostsFeedThunk.fulfilled, (state, action) => {
        const { key, append, items, nextCursor, hasNextPage } = action.payload;
        const previousItems = state.feedsByKey[key]?.items || [];
        const existingIds = new Set(previousItems.map((item) => item.id));
        const mergedItems = append
          ? [...previousItems, ...items.filter((item) => !existingIds.has(item.id))]
          : items;

        state.feedsByKey[key] = {
          items: mergedItems,
          nextCursor,
          hasNextPage,
          loading: false,
          loadingMore: false,
          error: null,
        };
      })
      .addCase(fetchPostsFeedThunk.rejected, (state, action) => {
        const key = action.payload?.key || feedKeyFor(action.meta.arg);
        const current = state.feedsByKey[key] || {
          items: [],
          nextCursor: null,
          hasNextPage: false,
        };
        state.feedsByKey[key] = {
          ...current,
          loading: false,
          loadingMore: false,
          error: action.payload?.error || { message: 'Unable to load discussions', status: null },
        };
      })
      .addCase(createPostThunk.fulfilled, (state, action) => {
        const created = action.payload;
        const key = feedKeyFor({
          feed: created.scope === 'SUBJECT' ? 'subject' : 'general',
          subjectId: created.subjectId,
        });
        const current = state.feedsByKey[key];
        if (current) {
          current.items = [created, ...current.items.filter((item) => item.id !== created.id)];
        }
      })
      .addCase(fetchPostByIdThunk.pending, (state) => {
        state.activePostLoading = true;
        state.activePostError = null;
      })
      .addCase(fetchPostByIdThunk.fulfilled, (state, action) => {
        state.activePostLoading = false;
        state.activePost = action.payload;
        state.activePostError = null;
      })
      .addCase(fetchPostByIdThunk.rejected, (state, action) => {
        state.activePostLoading = false;
        state.activePost = null;
        state.activePostError = action.payload || { message: 'Unable to load post', status: null };
      })
      .addCase(updatePostThunk.fulfilled, (state, action) => {
        const updated = action.payload;
        syncUpdatedPostInFeeds(state.feedsByKey, updated);
        if (state.activePost?.id === updated.id) {
          state.activePost = updated;
        }
      })
      .addCase(deletePostThunk.fulfilled, (state, action) => {
        const deletedId = action.payload?.id || action.meta.arg;
        removePostFromFeeds(state.feedsByKey, deletedId);
        delete state.commentsByPostId[deletedId];
        if (state.activePost?.id === deletedId) {
          state.activePost = null;
        }
      })
      .addCase(fetchCommentsThunk.pending, (state, action) => {
        const { postId, append } = action.meta.arg;
        const current = state.commentsByPostId[postId] || {
          items: [],
          nextCursor: null,
          hasNextPage: false,
          loading: false,
          loadingMore: false,
          error: null,
        };
        state.commentsByPostId[postId] = {
          ...current,
          loading: !append,
          loadingMore: Boolean(append),
          error: null,
        };
      })
      .addCase(fetchCommentsThunk.fulfilled, (state, action) => {
        const { postId, append, items, nextCursor, hasNextPage } = action.payload;
        const previousItems = state.commentsByPostId[postId]?.items || [];
        const existingIds = new Set(previousItems.map((item) => item.id));
        const mergedItems = append
          ? [...previousItems, ...items.filter((item) => !existingIds.has(item.id))]
          : items;

        state.commentsByPostId[postId] = {
          items: mergedItems,
          nextCursor,
          hasNextPage,
          loading: false,
          loadingMore: false,
          error: null,
        };
      })
      .addCase(fetchCommentsThunk.rejected, (state, action) => {
        const postId = action.payload?.postId || action.meta.arg.postId;
        const current = state.commentsByPostId[postId] || {
          items: [],
          nextCursor: null,
          hasNextPage: false,
        };
        state.commentsByPostId[postId] = {
          ...current,
          loading: false,
          loadingMore: false,
          error: action.payload?.error || { message: 'Unable to load comments', status: null },
        };
      })
      .addCase(createCommentThunk.fulfilled, (state, action) => {
        const { postId, comment } = action.payload;
        const current = state.commentsByPostId[postId] || {
          items: [],
          nextCursor: null,
          hasNextPage: false,
          loading: false,
          loadingMore: false,
          error: null,
        };
        if (!current.items.some((item) => item.id === comment.id)) {
          current.items.push(comment);
        }
        state.commentsByPostId[postId] = current;
        adjustPostCommentsCount(state, postId, 1);
      })
      .addCase(createReplyThunk.fulfilled, (state, action) => {
        const { postId, parentCommentId, reply } = action.payload;
        const current = state.commentsByPostId[postId];
        if (current) {
          current.items = current.items.map((comment) => {
            if (comment.id !== parentCommentId) return comment;
            const replies = comment.replies || [];
            if (replies.some((item) => item.id === reply.id)) return comment;
            return { ...comment, replies: [...replies, reply] };
          });
        }
        adjustPostCommentsCount(state, postId, 1);
      })
      .addCase(updateCommentThunk.pending, (state, action) => {
        const { postId, commentId, parentCommentId, body } = action.meta.arg;
        const current = state.commentsByPostId[postId];
        if (!current) return;
        state.commentSnapshots[action.meta.requestId] = {
          postId,
          items: current.items,
          commentsCount: state.activePost?.id === postId ? state.activePost.commentsCount : null,
        };
        current.items = applyOptimisticCommentEdit(current.items, {
          commentId,
          parentCommentId,
          body,
        });
      })
      .addCase(updateCommentThunk.fulfilled, (state, action) => {
        delete state.commentSnapshots[action.meta.requestId];
        const { postId, parentCommentId, updated } = action.payload;
        const current = state.commentsByPostId[postId];
        if (!current) return;
        current.items = current.items.map((comment) => {
          if (!parentCommentId && comment.id === updated.id) {
            return { ...updated, replies: comment.replies || updated.replies || [] };
          }
          if (parentCommentId && comment.id === parentCommentId) {
            return {
              ...comment,
              replies: (comment.replies || []).map((reply) =>
                reply.id === updated.id ? updated : reply
              ),
            };
          }
          return comment;
        });
      })
      .addCase(updateCommentThunk.rejected, (state, action) => {
        const snapshot = state.commentSnapshots[action.meta.requestId];
        if (snapshot) {
          if (state.commentsByPostId[snapshot.postId]) {
            state.commentsByPostId[snapshot.postId].items = snapshot.items;
          }
          delete state.commentSnapshots[action.meta.requestId];
        }
      })
      .addCase(deleteCommentThunk.pending, (state, action) => {
        const { postId, commentId, parentCommentId } = action.meta.arg;
        const current = state.commentsByPostId[postId];
        if (!current) return;
        state.commentSnapshots[action.meta.requestId] = {
          postId,
          items: current.items,
          commentsCount: state.activePost?.id === postId ? state.activePost.commentsCount : null,
        };
        current.items = applyOptimisticCommentDelete(current.items, {
          commentId,
          parentCommentId,
        });
        adjustPostCommentsCount(state, postId, -1);
      })
      .addCase(deleteCommentThunk.fulfilled, (state, action) => {
        delete state.commentSnapshots[action.meta.requestId];
      })
      .addCase(deleteCommentThunk.rejected, (state, action) => {
        const snapshot = state.commentSnapshots[action.meta.requestId];
        if (snapshot) {
          if (state.commentsByPostId[snapshot.postId]) {
            state.commentsByPostId[snapshot.postId].items = snapshot.items;
          }
          if (snapshot.commentsCount !== null && state.activePost?.id === snapshot.postId) {
            const delta = snapshot.commentsCount - Number(state.activePost.commentsCount ?? 0);
            adjustPostCommentsCount(state, snapshot.postId, delta);
          }
          delete state.commentSnapshots[action.meta.requestId];
        }
      })
      .addCase(togglePostLikeThunk.pending, (state, action) => {
        const { postId, nextLiked } = action.meta.arg;
        state.likePendingByPostId[postId] = true;
        const current = findPostLikeState(state, postId);
        if (current) {
          state.likeSnapshots[postId] = current;
          const delta = nextLiked ? (current.likedByMe ? 0 : 1) : current.likedByMe ? -1 : 0;
          applyPostLikeState(state, postId, {
            likedByMe: Boolean(nextLiked),
            likesCount: Math.max(0, current.likesCount + delta),
          });
        }
      })
      .addCase(togglePostLikeThunk.fulfilled, (state, action) => {
        const { postId, liked, likesCount } = action.payload;
        delete state.likePendingByPostId[postId];
        delete state.likeSnapshots[postId];
        applyPostLikeState(state, postId, {
          likedByMe: Boolean(liked),
          likesCount: Math.max(0, Number(likesCount ?? 0)),
        });
      })
      .addCase(togglePostLikeThunk.rejected, (state, action) => {
        const { postId } = action.meta.arg;
        delete state.likePendingByPostId[postId];
        const snapshot = state.likeSnapshots[postId];
        if (snapshot) {
          applyPostLikeState(state, postId, snapshot);
          delete state.likeSnapshots[postId];
        }
      });
  },
});

export const { resetSocialData } = socialSlice.actions;
export default socialSlice.reducer;
