import { useEffect } from 'react';
import { Routes, Route } from 'react-router-dom';
import { Provider, useDispatch } from 'react-redux';
import { Shell } from '@shared/components/Shell.jsx';
import { NotFoundPage } from '@shared/components/NotFoundPage.jsx';
import { RoleAccessDenied } from '@shared/components/RoleAccessDenied.jsx';
import { studentNavItems } from '@shared/components/navConfig.js';
import { DashboardPage } from './pages/DashboardPage.jsx';
import { SubjectsPage } from './pages/SubjectsPage.jsx';
import { SubjectTopicsPage } from './pages/SubjectTopicsPage.jsx';
import { TopicPage } from './pages/TopicPage.jsx';
import { QuizPage } from './pages/QuizPage.jsx';
import { ProgressPage } from './pages/ProgressPage.jsx';
import { LearningPathPage } from './pages/LearningPathPage.jsx';
import { QuizHistoryPage } from './pages/QuizHistoryPage.jsx';
import { QuizAttemptDetailsPage } from './pages/QuizAttemptDetailsPage.jsx';
import { StudentProfilePage } from './pages/StudentProfilePage.jsx';
import { FollowConnectionsPage } from './pages/FollowConnectionsPage.jsx';
import { CommunityFeedPage } from './pages/CommunityFeedPage.jsx';
import { SubjectDiscussionsPage } from './pages/SubjectDiscussionsPage.jsx';
import { PostDetailPage } from './pages/PostDetailPage.jsx';
import { AuthPage } from './pages/AuthPage.jsx';
import { useAuth } from '@shared/useAuth.js';
import { studentStore } from './store/store.js';
import { resetStudentData } from './store/studentDataSlice.js';
import { resetSocialData } from './store/socialSlice.js';

function StudentWorkspace() {
  const dispatch = useDispatch();
  const { user, loading, signIn, signOut } = useAuth();

  useEffect(() => {
    if (!user || user.role !== 'STUDENT') {
      dispatch(resetStudentData());
      dispatch(resetSocialData());
    }
  }, [dispatch, user?.id, user?.role]);

  async function handleSignOut() {
    dispatch(resetStudentData());
    dispatch(resetSocialData());
    await signOut();
  }

  if (loading) return <main className="landing"><p className="eyebrow">LearnX student workspace</p><h1>Checking your session...</h1></main>;
  if (!user) return <AuthPage onSuccess={signIn} />;
  if (user.role !== 'STUDENT') {
    return (
      <RoleAccessDenied
        requiredRole="Student"
        currentRole={user.role}
        alternateTo="/admin"
        alternateLabel="Go to Admin Workspace"
        onSignOut={handleSignOut}
      />
    );
  }

  return (
    <Shell role="Student" user={user} onLogout={handleSignOut} navItems={studentNavItems}>
      <Routes>
        <Route path="/" element={<DashboardPage />} />
        <Route path="subjects" element={<SubjectsPage />} />
        <Route path="subjects/:subjectId" element={<SubjectTopicsPage />} />
        <Route path="subjects/:subjectId/discussions" element={<SubjectDiscussionsPage />} />
        <Route path="topics/:topicId" element={<TopicPage />} />
        <Route path="quiz/:topicId" element={<QuizPage />} />
        <Route path="quiz/subject/:subjectId" element={<QuizPage />} />
        <Route path="progress" element={<ProgressPage />} />
        <Route path="reports" element={<ProgressPage />} />
        <Route path="learning-path" element={<LearningPathPage />} />
        <Route path="quiz-history" element={<QuizHistoryPage />} />
        <Route path="quiz-history/:attemptId" element={<QuizAttemptDetailsPage />} />
        <Route path="community" element={<CommunityFeedPage />} />
        <Route path="posts/:postId" element={<PostDetailPage />} />
        <Route path="profile" element={<StudentProfilePage />} />
        <Route path="profile/:studentId" element={<StudentProfilePage />} />
        <Route path="profile/:studentId/followers" element={<FollowConnectionsPage mode="followers" />} />
        <Route path="profile/:studentId/following" element={<FollowConnectionsPage mode="following" />} />
        <Route path="*" element={<NotFoundPage homeTo="/student" homeLabel="Back to Student Dashboard" />} />
      </Routes>
    </Shell>
  );
}

function StudentApp() {
  return (
    <Provider store={studentStore}>
      <StudentWorkspace />
    </Provider>
  );
}

export default StudentApp;
