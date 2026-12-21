// The host is the "shell": it owns the URL bar and lazily loads the admin
// and student apps as remote modules. In dev, importing the source files
// directly is simpler than running the federation build; in production,
// the two remotes below are separately deployed apps.

import { Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { Landing } from './Landing.jsx';
import { PublicSubjectPage } from './PublicSubjectPage.jsx';
import { AdminRemote, StudentRemote } from './remotes.jsx';
import { NotFoundPage } from '@shared/components/NotFoundPage.jsx';
import { RemoteErrorBoundary } from './components/RemoteErrorBoundary.jsx';
import '@shared/styles.css';

function App() {
  return (
    <BrowserRouter>
      <RemoteErrorBoundary>
        <Suspense fallback={<main className="landing">Loading LearnX&hellip;</main>}>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/subjects" element={<Landing />} />
            <Route path="/subjects/:subjectId" element={<PublicSubjectPage />} />
            <Route path="/admin/*" element={<AdminRemote />} />
            <Route path="/student/*" element={<StudentRemote />} />
            <Route path="*" element={<NotFoundPage homeTo="/" homeLabel="Return to LearnX Home" />} />
          </Routes>
        </Suspense>
      </RemoteErrorBoundary>
    </BrowserRouter>
  );
}

createRoot(document.getElementById('root')).render(<App />);
