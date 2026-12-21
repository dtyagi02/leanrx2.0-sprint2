import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { SubjectDetailPage } from './SubjectDetailPage.jsx';

vi.mock('@shared/services/subjectService.js', () => ({ subjectService: { getById: vi.fn() } }));
vi.mock('@shared/services/topicService.js', () => ({ topicService: { getBySubject: vi.fn(), remove: vi.fn(), save: vi.fn() } }));
vi.mock('@shared/services/questionService.js', () => ({ questionService: { getAll: vi.fn(), remove: vi.fn(), save: vi.fn() } }));
vi.mock('@shared/services/resourceService.js', () => ({ resourceService: { getAll: vi.fn(), remove: vi.fn(), save: vi.fn() } }));

import { subjectService } from '@shared/services/subjectService.js';
import { topicService } from '@shared/services/topicService.js';
import { questionService } from '@shared/services/questionService.js';
import { resourceService } from '@shared/services/resourceService.js';

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/admin/subjects/subject-1']}>
      <Routes>
        <Route path="/admin/subjects/:subjectId" element={<SubjectDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  subjectService.getById.mockResolvedValue({ id: 'subject-1', name: 'Java' });
  topicService.getBySubject.mockResolvedValue([]);
  questionService.getAll.mockResolvedValue([]);
  resourceService.getAll.mockResolvedValue([]);
});

describe('SubjectDetailPage tabs', () => {
  it('starts on Topics and switches to Questions with keyboard navigation', async () => {
    const user = userEvent.setup();
    renderPage();

    const topics = await screen.findByRole('tab', { name: 'Topics', selected: true });
    expect(screen.getByRole('button', { name: 'Add Topic' })).toBeInTheDocument();

    topics.focus();
    await user.keyboard('{ArrowRight}');

    expect(screen.getByRole('tab', { name: 'Questions', selected: true })).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Add Question' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add Topic' })).not.toBeInTheDocument();
  });
});
