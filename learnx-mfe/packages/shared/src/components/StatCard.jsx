// A single metric on a dashboard/overview grid. Pass `emptyNote` when the
// value is a real zero (e.g. zero students) so it reads as intentional
// rather than broken - never fabricate a bigger number instead.

import { Card } from './Card.jsx';

export function StatCard({ label, value, emptyNote }) {
  return (
    <Card className="metric">
      <p>{label}</p>
      <strong>{value}</strong>
      {emptyNote && Number(value) === 0 && <small> {emptyNote}</small>}
    </Card>
  );
}
