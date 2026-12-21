import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { enrollmentService } from '@shared/services/enrollmentService.js';
import { progressService } from '@shared/services/progressService.js';
import { analyticsService } from '@shared/services/analyticsService.js';
import { graphqlService } from '@shared/services/graphqlService.js';
import { analyseProgress } from '@shared/services/learningPathService.js';

function serializeError(err, fallback = 'Request failed') {
  return {
    message: err?.message || fallback,
    status: err?.status ?? null,
  };
}

function mergeTopicProgress(progressList = [], topicProgress) {
  if (!topicProgress?.topicId) return progressList;
  const targetId = String(topicProgress.topicId);
  const exists = progressList.some((entry) => String(entry.topicId) === targetId);
  if (exists) {
    return progressList.map((entry) => (
      String(entry.topicId) === targetId ? { ...entry, ...topicProgress } : entry
    ));
  }
  return [...progressList, topicProgress];
}

function mergeSubjectProgressIntoEnrollments(enrollments = [], subjectProgress, enrollmentUpdate) {
  const targetSubjectId = subjectProgress?.subjectId || enrollmentUpdate?.subjectId;
  if (!targetSubjectId) return enrollments;

  return enrollments.map((entry) => {
    if (String(entry.subjectId) !== String(targetSubjectId)) return entry;
    return {
      ...entry,
      ...(enrollmentUpdate ? { status: enrollmentUpdate.status, completedAt: enrollmentUpdate.completedAt } : {}),
      ...(subjectProgress
        ? {
            status: subjectProgress.status,
            completedAt: subjectProgress.completedAt,
            completedTopicsCount: subjectProgress.completedTopicsCount,
            totalTopicsCount: subjectProgress.totalTopicsCount,
            progressPercent: subjectProgress.progressPercent,
          }
        : {}),
    };
  });
}

export const fetchStudentWorkspace = createAsyncThunk(
  'studentData/fetchWorkspace',
  async (_, { rejectWithValue }) => {
    try {
      const workspace = await graphqlService.getStudentWorkspace();
      const subjects = workspace?.subjects || [];
      const enrollments = workspace?.enrollments || [];
      const topics = workspace?.topics || [];
      const questions = workspace?.questions || [];
      const resources = workspace?.resources || [];
      const progress = Array.isArray(workspace?.progress) ? workspace.progress : [];
      const attempts = workspace?.attempts || [];
      const analytics = workspace?.analytics !== undefined
        ? workspace.analytics
        : await analyticsService.getMyAnalytics().catch(() => null);
      const report = analyseProgress(topics, attempts, subjects, { resources });
      return {
        subjects,
        enrollments,
        topics,
        questions,
        resources,
        progress,
        attempts,
        analytics,
        report,
      };
    } catch (err) {
      return rejectWithValue(serializeError(err, 'Failed to load student data'));
    }
  },
);

export const refreshStudentAnalytics = createAsyncThunk(
  'studentData/refreshAnalytics',
  async () => analyticsService.getMyAnalytics().catch(() => null),
);

export const enrollInSubjectThunk = createAsyncThunk(
  'studentData/enrollInSubject',
  async (subjectId, { dispatch, rejectWithValue }) => {
    try {
      const created = await enrollmentService.enroll(subjectId);
      await dispatch(fetchStudentWorkspace());
      return created;
    } catch (err) {
      if (err?.status === 409 && !/archived/i.test(err?.message || '')) {
        await dispatch(fetchStudentWorkspace());
        return null;
      }
      return rejectWithValue(serializeError(err, 'Unable to enroll in this subject.'));
    }
  },
);

export const completeResourceThunk = createAsyncThunk(
  'studentData/completeResource',
  async (resourceId, { dispatch, rejectWithValue }) => {
    try {
      const result = await progressService.completeResource(resourceId);
      dispatch(refreshStudentAnalytics());
      return result;
    } catch (err) {
      return rejectWithValue(serializeError(err, 'Unable to mark resource complete.'));
    }
  },
);

export const completeTopicThunk = createAsyncThunk(
  'studentData/completeTopic',
  async (topicId, { dispatch, rejectWithValue }) => {
    try {
      const result = await progressService.completeTopic(topicId);
      dispatch(refreshStudentAnalytics());
      return result;
    } catch (err) {
      return rejectWithValue(serializeError(err, 'Topic does not meet completion requirements yet.'));
    }
  },
);

export const syncProgressAfterQuiz = createAsyncThunk(
  'studentData/syncProgressAfterQuiz',
  async () => {
    const [enrollments, progressReport, analytics] = await Promise.all([
      enrollmentService.getMyEnrollments(),
      progressService.getAllProgress(),
      analyticsService.getMyAnalytics().catch(() => null),
    ]);
    const progress = Array.isArray(progressReport) ? progressReport : (progressReport?.topics || []);
    return { enrollments, progress, analytics };
  },
);

export const submitQuizAttemptThunk = createAsyncThunk(
  'studentData/submitQuizAttempt',
  async (attemptPayload, { dispatch, rejectWithValue }) => {
    try {
      const savedAttempt = await progressService.recordAttempt(attemptPayload);
      dispatch(syncProgressAfterQuiz());
      return savedAttempt;
    } catch (err) {
      return rejectWithValue(serializeError(err, 'Could not save quiz attempt.'));
    }
  },
);

const initialState = {
  data: null,
  status: 'idle',
  error: null,
};

const studentDataSlice = createSlice({
  name: 'studentData',
  initialState,
  reducers: {
    resetStudentData() {
      return initialState;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchStudentWorkspace.pending, (state) => {
        if (!state.data) {
          state.status = 'loading';
        }
        state.error = null;
      })
      .addCase(fetchStudentWorkspace.fulfilled, (state, action) => {
        state.status = 'succeeded';
        state.data = action.payload;
        state.error = null;
      })
      .addCase(fetchStudentWorkspace.rejected, (state, action) => {
        state.status = 'failed';
        state.data = null;
        state.error = action.payload || serializeError(action.error);
      })
      .addCase(refreshStudentAnalytics.fulfilled, (state, action) => {
        if (state.data && action.payload) {
          state.data.analytics = action.payload;
        }
      })
      .addCase(syncProgressAfterQuiz.fulfilled, (state, action) => {
        if (!state.data || !action.payload) return;
        state.data.enrollments = action.payload.enrollments;
        state.data.progress = action.payload.progress;
        if (action.payload.analytics) {
          state.data.analytics = action.payload.analytics;
        }
      })
      .addCase(completeResourceThunk.fulfilled, (state, action) => {
        if (!state.data || !action.payload) return;
        const { topicProgress, subjectProgress, enrollment } = action.payload;
        state.data.progress = mergeTopicProgress(state.data.progress, topicProgress);
        state.data.enrollments = mergeSubjectProgressIntoEnrollments(
          state.data.enrollments,
          subjectProgress,
          enrollment,
        );
      })
      .addCase(completeTopicThunk.fulfilled, (state, action) => {
        if (!state.data || !action.payload) return;
        const { topicProgress, subjectProgress, enrollment } = action.payload;
        state.data.progress = mergeTopicProgress(state.data.progress, topicProgress);
        state.data.enrollments = mergeSubjectProgressIntoEnrollments(
          state.data.enrollments,
          subjectProgress,
          enrollment,
        );
      })
      .addCase(submitQuizAttemptThunk.fulfilled, (state, action) => {
        if (!state.data || !action.payload) return;
        const existingIndex = state.data.attempts.findIndex(
          (attempt) => String(attempt.id) === String(action.payload.id),
        );
        const nextAttempts = existingIndex >= 0
          ? state.data.attempts
          : [action.payload, ...state.data.attempts];
        state.data.attempts = nextAttempts;
        state.data.report = analyseProgress(
          state.data.topics,
          nextAttempts,
          state.data.subjects,
          { resources: state.data.resources },
        );
      });
  },
});

export const { resetStudentData } = studentDataSlice.actions;

export const selectStudentWorkspace = (state) => state.studentData;
export const selectStudentData = (state) => state.studentData.data;
export const selectStudentStatus = (state) => state.studentData.status;
export const selectStudentError = (state) => state.studentData.error;

export default studentDataSlice.reducer;
