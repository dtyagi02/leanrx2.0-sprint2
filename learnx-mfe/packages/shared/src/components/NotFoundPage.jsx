import { Link } from 'react-router-dom';
import { PageSection } from './PageHeader.jsx';
import { EmptyState } from './EmptyState.jsx';

export function NotFoundPage({
  eyebrow = 'Navigation',
  title = 'Page not found',
  description = 'The page you requested does not exist or has moved.',
  homeTo = '/',
  homeLabel = 'Go back home',
}) {
  return (
    <main className="landing" style={{ padding: '48px 24px', maxWidth: 820, margin: '0 auto' }}>
      <PageSection eyebrow={eyebrow} title={title}>
        <EmptyState
          title={title}
          action={<Link className="button" to={homeTo}>{homeLabel}</Link>}
        >
          {description}
        </EmptyState>
      </PageSection>
    </main>
  );
}
