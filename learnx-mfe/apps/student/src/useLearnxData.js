// Redux-backed hook that loads everything the student app needs once into the
// shared store and exposes action dispatchers for progress, enrollment, and quizzes.

import { useCallback, useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import {
  completeResourceThunk,
  completeTopicThunk,
  enrollInSubjectThunk,
  fetchStudentWorkspace,
  selectStudentWorkspace,
  submitQuizAttemptThunk,
} from './store/studentDataSlice.js';

export function useLearnxData() {
  const dispatch = useDispatch();
  const { data, status, error } = useSelector(selectStudentWorkspace);

  useEffect(() => {
    if (status === 'idle') {
      dispatch(fetchStudentWorkspace());
    }
  }, [dispatch, status]);

  const refresh = useCallback(async () => {
    await dispatch(fetchStudentWorkspace());
  }, [dispatch]);

  const enroll = useCallback(
    (subjectId) => dispatch(enrollInSubjectThunk(subjectId)).unwrap(),
    [dispatch],
  );

  const completeResource = useCallback(
    (resourceId) => dispatch(completeResourceThunk(resourceId)).unwrap(),
    [dispatch],
  );

  const completeTopic = useCallback(
    (topicId) => dispatch(completeTopicThunk(topicId)).unwrap(),
    [dispatch],
  );

  const submitQuizAttempt = useCallback(
    (attemptPayload) => dispatch(submitQuizAttemptThunk(attemptPayload)).unwrap(),
    [dispatch],
  );

  return {
    data,
    error,
    refresh,
    enroll,
    completeResource,
    completeTopic,
    submitQuizAttempt,
  };
}
