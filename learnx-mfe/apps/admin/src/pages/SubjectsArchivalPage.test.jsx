import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { SubjectsPage } from './SubjectsPage.jsx';

vi.mock('@shared/services/subjectService.js', () => ({
  subjectService: {
    getAllAdmin: vi.fn(),
    save: vi.fn(),
    remove: vi.fn(),
    setArchived: vi.fn(),
  },
}));
vi.mock('@shared/services/topicService.js', () => ({
  topicService: { getAll: vi.fn() },
}));
vi.mock('@shared/services/questionService.js', () => ({
  questionService: { getAll: vi.fn() },
}));
vi.mock('@shared/services/resourceService.js', () => ({
  resourceService: { getAll: vi.fn() },
}));

import { subjectService } from '@shared/services/subjectService.js';
import { topicService } from '@shared/services/topicService.js';
import { questionService } from '@shared/services/questionService.js';
import { resourceService } from '@shared/services/resourceService.js';

const SUB_ID = '65f1a2b3c4d5e6f7a8b9c0d1';

describe('Admin SubjectsPage Archive & Unarchive Flows', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    topicService.getAll.mockResolvedValue([]);
    questionService.getAll.mockResolvedValue([]);
    resourceService.getAll.mockResolvedValue([]);
  });

  it('archives and unarchives a subject with confirmation modal and handles delete 409 conflict CTA', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    subjectService.getAllAdmin
      .mockResolvedValueOnce([
        { id: SUB_ID, name: 'Java Programming', difficulty: 'Beginner', isArchived: false },
      ])
      .mockResolvedValueOnce([
        { id: SUB_ID, name: 'Java Programming', difficulty: 'Beginner', isArchived: true },
      ])
      .mockResolvedValueOnce([
        { id: SUB_ID, name: 'Java Programming', difficulty: 'Beginner', isArchived: false },
      ]);

    const conflictErr = Object.assign(
      new Error('Subject has discussion history; archive the subject instead'),
      { status: 409 }
    );
    subjectService.remove.mockRejectedValueOnce(conflictErr);
    subjectService.setArchived
      .mockResolvedValueOnce({ id: SUB_ID, name: 'Java Programming', isArchived: true })
      .mockResolvedValueOnce({ id: SUB_ID, name: 'Java Programming', isArchived: false });

    render(
      <MemoryRouter>
        <SubjectsPage />
      </MemoryRouter>
    );

    expect(await screen.findByText('Java Programming')).toBeInTheDocument();

    // Deleting subject with discussions surfaces 409 conflict & offers Archive Subject action
    await user.click(screen.getByRole('button', { name: 'Delete Java Programming' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Subject has discussion history; archive the subject instead'
    );

    await user.click(screen.getByRole('button', { name: 'Archive Subject' }));
    await user.click(screen.getByRole('button', { name: 'Confirm Archive' }));

    await waitFor(() => {
      expect(subjectService.setArchived).toHaveBeenCalledWith(SUB_ID, true);
    });
    expect(await screen.findByText('Archived')).toBeInTheDocument();

    // Unarchive
    await user.click(screen.getByRole('button', { name: 'Unarchive Java Programming' }));
    await user.click(screen.getByRole('button', { name: 'Confirm Unarchive' }));

    await waitFor(() => {
      expect(subjectService.setArchived).toHaveBeenLastCalledWith(SUB_ID, false);
    });
    await waitFor(() => {
      expect(screen.queryByText('Archived')).not.toBeInTheDocument();
    });
  });
});
