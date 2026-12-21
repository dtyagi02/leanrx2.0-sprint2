import { PageSection } from '@shared/components/PageHeader.jsx';
import { Card } from '@shared/components/Card.jsx';

export function SettingsPage() {
  return (
    <PageSection eyebrow="Administration" title="Settings">
      <Card>
        <h2>Account</h2>
        <p className="muted"></p>
      </Card>
    </PageSection>
  );
}
