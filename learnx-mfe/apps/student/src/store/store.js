import { configureStore } from '@reduxjs/toolkit';
import studentDataReducer from './studentDataSlice.js';

export function createStudentStore(preloadedState) {
  return configureStore({
    reducer: {
      studentData: studentDataReducer,
    },
    preloadedState,
  });
}

export const studentStore = createStudentStore();
