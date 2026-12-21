// Shown whenever a page's data failed to load - most commonly because the
// LearnX Express backend isn't running. Distinct from EmptyState (which means
// "loaded fine, there's just nothing here yet"): this means "we don't
// actually know what's here."

import { WifiOff } from 'lucide-react';

export function ApiErrorState({ onRetry }) {
  return (
    <div className="empty">
      <WifiOff size={34} aria-hidden="true" />
      <h2>Unable to connect to LearnX API</h2>
      <p>
        The backend may not be running. Start it with <code>npm run dev</code> in the
        <code> learnx-api</code> directory, then try again.
      </p>
      {onRetry && <button className="button" onClick={onRetry}>Try again</button>}
    </div>
  );
}
