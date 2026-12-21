import { configureStore } from '@reduxjs/toolkit';
import studentDataReducer from './studentDataSlice.js';
import socialReducer from './socialSlice.js';

export function createStudentStore(preloadedState) {
  return configureStore({
    reducer: {
      studentData: studentDataReducer,
      social: socialReducer,
    },
    preloadedState,
  });
}

export const studentStore = createStudentStore();
