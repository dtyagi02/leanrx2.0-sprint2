import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Modal } from './Modal.jsx';

describe('Modal', () => {
  it('exposes dialog semantics linked to its title for screen readers', () => {
    render(
      <Modal titleId="t1" title="Submit your quiz?" onClose={() => {}}>
        <p>Body</p>
      </Modal>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Submit your quiz?' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
  });

  it('calls onClose when the Escape key is pressed', async () => {
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(
      <Modal titleId="t1" title="Submit your quiz?" onClose={onClose}>
        <p>Body</p>
      </Modal>,
    );

    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('moves focus into the dialog when it opens', async () => {
    render(
      <Modal titleId="t1" title="Submit your quiz?" onClose={() => {}}>
        <p>Body</p>
      </Modal>,
    );

    await waitFor(() => expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus());
  });

  it('calls onClose when the Close button is activated', async () => {
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(
      <Modal titleId="t1" title="Submit your quiz?" onClose={onClose}>
        <p>Body</p>
      </Modal>,
    );

    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not close when clicking inside the dialog content', async () => {
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(
      <Modal titleId="t1" title="Submit your quiz?" onClose={onClose}>
        <p>Unanswered questions will be marked incorrect.</p>
      </Modal>,
    );

    await user.click(screen.getByText('Unanswered questions will be marked incorrect.'));
    expect(onClose).not.toHaveBeenCalled();
  });
});
