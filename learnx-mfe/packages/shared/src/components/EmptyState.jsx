// A consistent, intentional-looking empty state. Used any time a list has
// zero items (no students yet, no resources yet, etc) instead of a blank
// or broken-looking screen.

import { Inbox } from 'lucide-react';

export function EmptyState({ title, children, action }) {
  return (
    <div className="empty">
      <Inbox size={34} aria-hidden="true" />
      <h2>{title}</h2>
      <p>{children}</p>
      {action}
    </div>
  );
}
