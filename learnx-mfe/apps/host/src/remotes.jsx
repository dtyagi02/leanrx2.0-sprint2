// Wraps React.lazy so the rest of the app doesn't need to know that admin
// and student are loaded differently depending on dev vs. production.
import { lazy } from 'react';

const loadAdmin = import.meta.env.DEV
  ? () => import('../../admin/src/AdminApp.jsx')
  : () => import('admin/AdminApp');

const loadStudent = import.meta.env.DEV
  ? () => import('../../student/src/StudentApp.jsx')
  : () => import('student/StudentApp');

export const AdminRemote = lazy(loadAdmin);
export const StudentRemote = lazy(loadStudent);
