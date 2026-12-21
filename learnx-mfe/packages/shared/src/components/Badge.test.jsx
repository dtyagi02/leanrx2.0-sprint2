import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Badge, toneForLevel } from './Badge.jsx';

describe('Badge', () => {
  it('renders its label text', () => {
    render(<Badge tone="success">Mastered</Badge>);
    expect(screen.getByText('Mastered')).toBeInTheDocument();
  });

  it('applies the warning class for the warning tone', () => {
    render(<Badge tone="warning">Developing</Badge>);
    expect(screen.getByText('Developing')).toHaveClass('tag', 'warning');
  });

  it('defaults to the success tone (no extra class) when none is given', () => {
    render(<Badge>Great</Badge>);
    const el = screen.getByText('Great');
    expect(el).toHaveClass('tag');
    expect(el).not.toHaveClass('warning', 'danger', 'muted');
  });
});

describe('toneForLevel', () => {
  it('maps "Needs attention" to the danger tone', () => {
    expect(toneForLevel('Needs attention')).toBe('danger');
  });

  it('maps "Developing" to the warning tone', () => {
    expect(toneForLevel('Developing')).toBe('warning');
  });

  it('maps any other mastery level (e.g. "Mastered") to the success tone', () => {
    expect(toneForLevel('Mastered')).toBe('success');
  });
});
