// Small colored label used for mastery levels, difficulty, etc.
// tone: 'success' (default) | 'warning' | 'danger'

const toneClass = { success: '', warning: 'warning', danger: 'danger', muted: 'muted' };

export function Badge({ tone = 'success', children }) {
  return <span className={`tag ${toneClass[tone]}`}>{children}</span>;
}

// Maps a mastery level to the right visual tone in one place, so every
// page (dashboard, subjects, learning path, report) stays consistent.
export function toneForLevel(level) {
  if (level === 'Needs attention') return 'danger';
  if (level === 'Developing') return 'warning';
  return 'success';
}
