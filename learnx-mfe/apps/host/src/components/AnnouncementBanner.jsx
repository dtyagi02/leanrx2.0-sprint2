import { useState } from 'react';
import { ArrowRight, Sparkles, X } from 'lucide-react';
import { Link } from 'react-router-dom';

export function AnnouncementBanner() {
  const [visible, setVisible] = useState(true);

  if (!visible) return null;

  return (
    <aside className="lx-announcement" aria-label="LearnX announcement">
      <div className="lx-container lx-announcement-inner">
        <div className="lx-announcement-message">
          <span className="lx-announcement-icon" aria-hidden="true">
            <Sparkles size={16} />
          </span>
          <p>
            <strong>New on LearnX:</strong> educators are joining the platform to share expert resources and learning content.
          </p>
        </div>
        <div className="lx-announcement-actions">
          <Link to="/student" className="lx-announcement-link">
            Explore learning <ArrowRight size={15} />
          </Link>
          <button
            type="button"
            className="lx-announcement-dismiss"
            aria-label="Dismiss announcement"
            onClick={() => setVisible(false)}
          >
            <X size={17} />
          </button>
        </div>
      </div>
    </aside>
  );
}
