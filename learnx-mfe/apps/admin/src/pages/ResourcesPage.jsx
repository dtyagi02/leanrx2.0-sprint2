// All learning resources across every subject (brief section 12).

import { useEffect, useState } from 'react';
import { ExternalLink, Trash2 } from 'lucide-react';
import { PageSection } from '@shared/components/PageHeader.jsx';
import { ApiErrorState } from '@shared/components/ApiErrorState.jsx';
import { Card } from '@shared/components/Card.jsx';
import { Badge } from '@shared/components/Badge.jsx';
import { EmptyState } from '@shared/components/EmptyState.jsx';
import { Skeleton } from '@shared/components/Skeleton.jsx';
import { topicService } from '@shared/services/topicService.js';
import { resourceService } from '@shared/services/resourceService.js';

export function ResourcesPage() {
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);

  async function load() {
    setError(null);
    try {
      const [resources, topics] = await Promise.all([resourceService.getAll(), topicService.getAll()]);
      setState({ resources, topics });
    } catch (err) {
      setState(null);
      setError(err);
    }
  }

  useEffect(() => { load(); }, []);

  async function handleDelete(id) {
    await resourceService.remove(id);
    load();
  }

  if (error) return <PageSection eyebrow="Content management" title="Resources"><ApiErrorState onRetry={load} /></PageSection>;
  if (!state) return <PageSection eyebrow="Content management" title="Resources"><Skeleton count={4} /></PageSection>;

  const topicName = (id) => state.topics.find((t) => t.id === id)?.name || id;

  return (
    <PageSection eyebrow="Content management" title="Resources">
      {state.resources.length === 0 ? (
        <EmptyState title="No resources yet">
          Open a subject and add resources from its Resources tab.
        </EmptyState>
      ) : (
        <div className="list">
          {state.resources.map((resource) => (
            <Card key={resource.id}>
              <div className="row">
                <div>
                  <strong>{resource.title}</strong>
                  <p className="muted">{topicName(resource.topicId)} &middot; {resource.estimatedMinutes} min</p>
                </div>
                <div className="toolbar" style={{ alignItems: 'center' }}>
                  <Badge>{resource.type}</Badge>
                  <a className="profile" href={resource.url} target="_blank" rel="noreferrer" aria-label={`Open ${resource.title}`}><ExternalLink size={17} /></a>
                  <button className="profile" aria-label={`Delete ${resource.title}`} onClick={() => handleDelete(resource.id)}><Trash2 size={17} /></button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </PageSection>
  );
}
