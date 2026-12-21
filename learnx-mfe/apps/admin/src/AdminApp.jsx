import { Routes, Route } from 'react-router-dom';
import { Shell } from '@shared/components/Shell.jsx';
import { NotFoundPage } from '@shared/components/NotFoundPage.jsx';
import { RoleAccessDenied } from '@shared/components/RoleAccessDenied.jsx';
import { getAdminNavItems } from '@shared/components/navConfig.js';
import { useAdminAuth } from './useAdminAuth.js';
import { LoginPage } from './pages/LoginPage.jsx';
import { OverviewPage } from './pages/OverviewPage.jsx';
import { SubjectsPage } from './pages/SubjectsPage.jsx';
import { SubjectDetailPage } from './pages/SubjectDetailPage.jsx';
import { QuestionsPage } from './pages/QuestionsPage.jsx';
import { ResourcesPage } from './pages/ResourcesPage.jsx';
import { StudentsPage } from './pages/StudentsPage.jsx';
import { StudentDetailPage } from './pages/StudentDetailPage.jsx';
import { StudentAttemptDetailsPage } from './pages/StudentAttemptDetailsPage.jsx';
import { ReportsPage } from './pages/ReportsPage.jsx';
import { ModerationQueuePage } from './pages/ModerationQueuePage.jsx';
import { SettingsPage } from './pages/SettingsPage.jsx';

function AdminApp() {
  const { user, loading, signedIn, canModerateSocial, signIn, signOut } = useAdminAuth();

  if (loading) return <main className="landing"><p className="eyebrow">LearnX administration</p><h1>Checking your session...</h1></main>;
  if (!user) return <LoginPage onSuccess={signIn} />;
  if (!signedIn) {
    return (
      <RoleAccessDenied
        requiredRole="Admin"
        currentRole={user.role}
        alternateTo="/student"
        alternateLabel="Go to Student Workspace"
        onSignOut={signOut}
      />
    );
  }

  const navItems = getAdminNavItems(user);

  return (
    <Shell role="Admin" user={user} onLogout={signOut} navItems={navItems}>
      <Routes>
        <Route path="/" element={<OverviewPage />} />
        <Route path="subjects" element={<SubjectsPage />} />
        <Route path="subjects/:subjectId" element={<SubjectDetailPage />} />
        <Route path="questions" element={<QuestionsPage />} />
        <Route path="resources" element={<ResourcesPage />} />
        <Route path="students" element={<StudentsPage />} />
        <Route path="students/:studentId" element={<StudentDetailPage />} />
        <Route path="students/:studentId/attempts/:attemptId" element={<StudentAttemptDetailsPage />} />
        <Route path="reports" element={<ReportsPage />} />
        <Route
          path="moderation"
          element={
            canModerateSocial ? (
              <ModerationQueuePage />
            ) : (
              <RoleAccessDenied
                requiredRole="Designated Social Moderator"
                currentRole={user.role}
                alternateTo="/admin"
                alternateLabel="Back to Admin Overview"
                onSignOut={signOut}
              />
            )
          }
        />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="*" element={<NotFoundPage homeTo="/admin" homeLabel="Back to Admin Overview" />} />
      </Routes>
    </Shell>
  );
}

export default AdminApp;
