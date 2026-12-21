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

const initialState = {
  feedsByKey: {},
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
        if (state.activePost?.id === deletedId) {
          state.activePost = null;
        }
      });
  },
});

export const { resetSocialData } = socialSlice.actions;
export default socialSlice.reducer;
