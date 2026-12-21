import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { NotFoundPage } from '@shared/components/NotFoundPage.jsx';
import { RoleAccessDenied } from '@shared/components/RoleAccessDenied.jsx';
import { RemoteErrorBoundary } from './components/RemoteErrorBoundary.jsx';
import { PublicSubjectPage } from './PublicSubjectPage.jsx';

vi.mock('@shared/services/subjectService.js', () => ({
  subjectService: { getById: vi.fn() },
}));

import { subjectService } from '@shared/services/subjectService.js';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('Phase 6 Host public subject details, NotFoundPage, and RoleAccessDenied', () => {
  it('renders public course details with enrollment sign-in CTA', async () => {
    subjectService.getById.mockResolvedValue({
      id: '65f1a2b3c4d5e6f7a8b9c0d1',
      name: 'Java Programming',
      description: 'Master Java fundamentals.',
      difficulty: 'Beginner',
    });

    render(
      <MemoryRouter initialEntries={['/subjects/65f1a2b3c4d5e6f7a8b9c0d1']}>
        <Routes>
          <Route path="/subjects/:subjectId" element={<PublicSubjectPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: 'Java Programming' })).toBeInTheDocument();
    expect(screen.getByText('Beginner')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Sign in or Register to Enroll/i })).toHaveAttribute(
      'href',
      '/student/subjects/65f1a2b3c4d5e6f7a8b9c0d1',
    );
  });

  it('renders NotFoundPage for unknown routes', () => {
    render(
      <MemoryRouter initialEntries={['/does-not-exist']}>
        <Routes>
          <Route path="*" element={<NotFoundPage homeTo="/" homeLabel="Return to LearnX Home" />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Return to LearnX Home' })).toHaveAttribute('href', '/');
  });

  it('renders RoleAccessDenied with sign-out and alternate workspace link', async () => {
    const user = userEvent.setup();
    const onSignOut = vi.fn().mockResolvedValue();

    render(
      <MemoryRouter>
        <RoleAccessDenied
          requiredRole="Admin"
          currentRole="STUDENT"
          alternateTo="/student"
          alternateLabel="Go to Student Workspace"
          onSignOut={onSignOut}
        />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'Access denied' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to Student Workspace' })).toHaveAttribute('href', '/student');
    await user.click(screen.getByRole('button', { name: /Sign out and switch account/i }));
    await waitFor(() => expect(onSignOut).toHaveBeenCalledTimes(1));
  });

  it('renders RemoteErrorBoundary fallback instead of a blank screen when a workspace fails to load', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    function BrokenRemote() {
      throw new Error('Failed to fetch remoteEntry.js');
    }

    try {
      render(
        <MemoryRouter>
          <RemoteErrorBoundary>
            <BrokenRemote />
          </RemoteErrorBoundary>
        </MemoryRouter>,
      );

      expect(screen.getByRole('heading', { level: 1, name: 'Unable to load workspace' })).toBeInTheDocument();
      expect(screen.getByText('Failed to fetch remoteEntry.js')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Reload page' })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Return to LearnX Home' })).toHaveAttribute('href', '/');
    } finally {
      spy.mockRestore();
    }
  });
});
