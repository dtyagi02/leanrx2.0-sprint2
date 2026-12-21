import { Link } from 'react-router-dom';
import { Card } from './Card.jsx';
import { PageSection } from './PageHeader.jsx';

export function RoleAccessDenied({
  requiredRole,
  currentRole,
  alternateTo,
  alternateLabel,
  onSignOut,
}) {
  return (
    <main className="landing" style={{ padding: '48px 24px', maxWidth: 720, margin: '0 auto' }}>
      <PageSection eyebrow="Authorization" title="Access denied">
        <Card>
          <h2>{requiredRole} permissions required</h2>
          <p className="muted" style={{ marginTop: 8 }}>
            You are currently signed in with the <strong>{currentRole}</strong> role, which cannot access this workspace.
          </p>
          <div className="toolbar" style={{ marginTop: 16, gap: 12, flexWrap: 'wrap' }}>
            {alternateTo && (
              <Link className="button" to={alternateTo}>
                {alternateLabel}
              </Link>
            )}
            {onSignOut && (
              <button type="button" className="button secondary" onClick={onSignOut}>
                Sign out and switch account
              </button>
            )}
          </div>
        </Card>
      </PageSection>
    </main>
  );
}
