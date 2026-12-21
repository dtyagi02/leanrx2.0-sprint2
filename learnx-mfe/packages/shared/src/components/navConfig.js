// Which nav items and icon each role sees in the sidebar. Kept in one small
// file so Shell.jsx doesn't have to know about every page individually.

import {
  LayoutDashboard, BookOpen, Users, BarChart3, ShieldAlert, Route, History, User, MessageSquare,
} from 'lucide-react';

export const adminNavItems = [
  { label: 'Overview', to: '/admin', icon: LayoutDashboard, end: true },
  { label: 'Subjects', to: '/admin/subjects', icon: BookOpen },
  { label: 'Students', to: '/admin/students', icon: Users },
  { label: 'Reports', to: '/admin/reports', icon: BarChart3 },
];

export const adminModeratorNavItem = {
  label: 'Moderation',
  to: '/admin/moderation',
  icon: ShieldAlert,
};

export function getAdminNavItems(user) {
  if (user?.role === 'ADMIN' && user?.canModerateSocial === true) {
    return [...adminNavItems, adminModeratorNavItem];
  }
  return adminNavItems;
}

export const studentNavItems = [
  { label: 'Home', to: '/student', icon: LayoutDashboard, end: true },
  { label: 'Subjects', to: '/student/subjects', icon: BookOpen },
  { label: 'Learning Path', to: '/student/learning-path', icon: Route },
  { label: 'Progress', to: '/student/progress', icon: BarChart3 },
  { label: 'Quiz History', to: '/student/quiz-history', icon: History },
  { label: 'Community', to: '/student/community', icon: MessageSquare },
  { label: 'Profile', to: '/student/profile', icon: User },
];
